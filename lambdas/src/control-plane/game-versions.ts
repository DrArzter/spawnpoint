/*
 * The versions a field of a game's preset may name (ADR-0116 section 2). A
 * game module declares where they come from on its preset schema
 * (`x-version-list`): one source, or one per value of another field. A source
 * URL may name other spec fields as `{path}`; the console sends their values.
 */

export type VersionSource =
  | Readonly<{ kind: "mojang"; url: string; types: readonly string[] }>
  | Readonly<{ kind: "fabric-meta"; url: string }>
  | Readonly<{ kind: "forge-maven"; url: string; key: string }>
  | Readonly<{ kind: "docker-hub-tags"; url: string; pattern: string }>
  // A game whose runtime publishes no versions declares them on its schema.
  | Readonly<{ kind: "fixed"; versions: readonly string[] }>;

/** One source, or the source that the value at `by` picks. */
export type VersionList = Readonly<{ source: VersionSource } | { by: string; sources: Readonly<Record<string, VersionSource>> }>;

export type GameVersion = Readonly<{ id: string; releasedAt: string | null }>;

/** Reads a document by URL; an adapter fetches and caches it. */
export type VersionDocuments = Readonly<{ read(url: string): Promise<unknown> }>;

/** A list that cannot be read with the values given: a missing value, or one with no list. */
export class VersionQueryError extends Error {}

const record = (value: unknown): Readonly<Record<string, unknown>> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null;

const PLACEHOLDER = /\{([a-z0-9_.]+)\}/g;
const placeholders = (text: string) => [...text.matchAll(PLACEHOLDER)].map((match) => match[1]!);

function sourceOf(value: unknown, gameId: string): VersionSource {
  const declared = record(value);
  const url = declared?.url;
  const fail = () => new Error(`${gameId} preset schema declares an invalid version list`);
  if (declared?.kind === "fixed") {
    const versions = declared.versions;
    if (!Array.isArray(versions) || versions.length === 0 || !versions.every((version) => typeof version === "string" && version !== "")) throw fail();
    return { kind: "fixed", versions };
  }
  if (typeof url !== "string" || !url.startsWith("https://")) throw fail();
  switch (declared?.kind) {
    case "mojang": {
      const types = declared.types;
      if (!Array.isArray(types) || types.length === 0 || !types.every((type) => typeof type === "string")) throw fail();
      return { kind: "mojang", url, types };
    }
    case "fabric-meta":
      return { kind: "fabric-meta", url };
    case "docker-hub-tags": {
      const pattern = declared.pattern;
      if (typeof pattern !== "string" || !pattern.startsWith("^") || !pattern.endsWith("$")) throw fail();
      try { new RegExp(pattern); } catch { throw fail(); }
      return { kind: "docker-hub-tags", url, pattern };
    }
    case "forge-maven":
      if (typeof declared.key !== "string" || declared.key === "") throw fail();
      return { kind: "forge-maven", url, key: declared.key };
    default:
      throw fail();
  }
}

/** A field's declared list, or null when it declares none. */
export function versionListOf(declared: unknown, gameId: string): VersionList | null {
  if (declared === undefined) return null;
  const list = record(declared);
  if (list !== null && "by" in list) {
    const sources = record(list.lists);
    if (typeof list.by !== "string" || sources === null || Object.keys(sources).length === 0) {
      throw new Error(`${gameId} preset schema declares an invalid version list`);
    }
    return { by: list.by, sources: Object.fromEntries(Object.entries(sources).map(([value, source]) => [value, sourceOf(source, gameId)])) };
  }
  return { source: sourceOf(declared, gameId) };
}

/** The spec fields a list needs before it can be read. */
export function listDependencies(list: VersionList): readonly string[] {
  const sources = "source" in list ? [list.source] : Object.values(list.sources);
  const named = sources.flatMap((source) => source.kind === "fixed" ? [] : [...placeholders(source.url), ...(source.kind === "forge-maven" ? placeholders(source.key) : [])]);
  return [...new Set(["by" in list ? [list.by] : [], named].flat())];
}

// A value names a version: no path segment such as "..", nothing a URL would read as structure.
const VALUE = /^[A-Za-z0-9+_-][A-Za-z0-9.+_-]{0,63}$/;

const fill = (template: string, values: Readonly<Record<string, string>>, encode: boolean) =>
  template.replace(PLACEHOLDER, (_whole, path: string) => {
    const value = values[path];
    if (value === undefined || value === "") throw new VersionQueryError(`missing ${path}`);
    if (!VALUE.test(value)) throw new VersionQueryError(`invalid ${path}`);
    return encode ? encodeURIComponent(value) : value;
  });

/** Mojang's version manifest, newest first, only the declared types. */
export function mojangVersions(document: unknown, types: readonly string[]): readonly GameVersion[] {
  const versions = record(document)?.versions;
  if (!Array.isArray(versions)) throw new Error("the Mojang version manifest has no versions");
  return versions.flatMap((entry) => {
    const version = record(entry);
    const id = version?.id;
    const releasedAt = version?.releaseTime;
    if (typeof id !== "string" || typeof releasedAt !== "string" || !types.includes(String(version?.type))) return [];
    return [{ id, releasedAt }];
  });
}

/** Fabric's loaders for one game version, newest first, stable ones only. */
export function fabricVersions(document: unknown): readonly GameVersion[] {
  if (!Array.isArray(document)) throw new Error("the Fabric loader list is not a list");
  return document.flatMap((entry) => {
    const loader = record(record(entry)?.loader);
    return typeof loader?.version === "string" && loader.stable === true ? [{ id: loader.version, releasedAt: null }] : [];
  });
}

/** Forge's builds for one game version, newest first, without the game version prefix. */
export function forgeVersions(document: unknown, key: string): readonly GameVersion[] {
  const builds = record(document)?.[key];
  if (builds === undefined) return [];
  if (!Array.isArray(builds)) throw new Error("the Forge version list is malformed");
  return builds.filter((build): build is string => typeof build === "string" && build.startsWith(`${key}-`))
    .map((build) => ({ id: build.slice(key.length + 1), releasedAt: null }))
    .reverse();
}

const versionParts = (id: string) => id.split(/\D+/).filter(Boolean).map(Number);
function newerFirst(a: string, b: string): number {
  const left = versionParts(a), right = versionParts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** An image's tags on Docker Hub that name a version, newest version first. Other tags (latest, a variant) are left out. */
export function dockerHubVersions(document: unknown, pattern: string): readonly GameVersion[] {
  const results = record(document)?.results;
  if (!Array.isArray(results)) throw new Error("the Docker Hub tag list has no results");
  const named = new RegExp(pattern);
  return results.flatMap((entry) => {
    const tag = record(entry);
    const id = tag?.name;
    if (typeof id !== "string" || !named.test(id)) return [];
    return [{ id, releasedAt: typeof tag?.last_updated === "string" ? tag.last_updated : null }];
  }).sort((a, b) => newerFirst(a.id, b.id));
}

/** The versions a field may name, given the values of the fields its list needs. */
export async function listVersions(list: VersionList, values: Readonly<Record<string, string>>, documents: VersionDocuments): Promise<readonly GameVersion[]> {
  let source: VersionSource | undefined;
  if ("source" in list) source = list.source;
  else {
    const picked = values[list.by];
    source = picked !== undefined && Object.hasOwn(list.sources, picked) ? list.sources[picked] : undefined;
  }
  if (source === undefined) throw new VersionQueryError(`no list for ${"by" in list ? list.by : "field"}`);
  if (source.kind === "fixed") return source.versions.map((id) => ({ id, releasedAt: null }));
  const document = await documents.read(fill(source.url, values, true));
  switch (source.kind) {
    case "mojang": return mojangVersions(document, source.types);
    case "fabric-meta": return fabricVersions(document);
    case "forge-maven": return forgeVersions(document, fill(source.key, values, false));
    case "docker-hub-tags": return dockerHubVersions(document, source.pattern);
  }
}
