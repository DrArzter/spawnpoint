// The release manifest reader (ADR-0116): one view of a schema 1 or schema 2
// manifest. The host reader, server/scripts/release-manifest.jq, gives the same
// view; both are held to server/tests/fixtures/release-manifest.

export type ManifestFile = Readonly<{ path: string; sha256: string; bytes: number }>;
export type NamedManifestFile = Readonly<ManifestFile & { name: string }>;
export type ManifestSource = Readonly<{ kind: string; origin: string | null; revision: string | null; profile_digest?: string }>;
/** The game's own part. Only the keys a game has are present. */
export type ManifestSpec = Readonly<Record<string, unknown>>;

export type ReleaseManifestView = Readonly<{
  game: string | null;
  preset: string | null;
  source: ManifestSource | null;
  server_files: readonly ManifestFile[];
  world_data: readonly string[];
  client_files: readonly ManifestFile[];
  spec: ManifestSpec;
}>;

type Item = Readonly<Record<string, unknown>>;

function record(value: unknown): Item | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Item : null;
}

function list(value: unknown): readonly Item[] {
  return Array.isArray(value) ? value.flatMap((entry): Item[] => { const item = record(entry); return item ? [item] : []; }) : [];
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isV2(manifest: Item): boolean {
  return manifest.schema_version === 2;
}

// An entry without a path, digest and size is left out.
function files(entries: readonly Item[], path: (entry: Item) => unknown): readonly ManifestFile[] {
  return entries.flatMap((entry) => {
    const name = path(entry);
    return typeof name === "string" && typeof entry.sha256 === "string" && typeof entry.bytes === "number"
      ? [{ path: name, sha256: entry.sha256, bytes: entry.bytes }]
      : [];
  });
}

/** Schema 1 manifests before games were named belong to `legacy`. */
export function manifestGame(manifest: unknown, legacy: string | null): string | null {
  return text(record(manifest)?.game) ?? legacy;
}

export function manifestPreset(manifest: unknown): string | null {
  const value = record(manifest) ?? {};
  return isV2(value) ? text(value.preset) : text(record(value.source_profile)?.id);
}

/** Where the preset came from; a schema 1 release came from a GitHub snapshot. */
export function manifestSource(manifest: unknown): ManifestSource | null {
  const value = record(manifest) ?? {};
  if (isV2(value)) {
    const source = record(value.source);
    if (!source || typeof source.kind !== "string") return null;
    const digest = text(source.profile_digest);
    return { kind: source.kind, origin: text(source.origin), revision: text(source.revision), ...(digest ? { profile_digest: digest } : {}) };
  }
  const profile = record(value.source_profile);
  return profile ? { kind: "github-snapshot", origin: text(profile.repository), revision: text(profile.commit) } : null;
}

/** Every file the server runs, by its path in the release: mods/ and overrides/ in schema 1. */
export function serverFiles(manifest: unknown): readonly ManifestFile[] {
  const value = record(manifest) ?? {};
  const server = record(value.server) ?? {};
  if (isV2(value)) return files(list(server.files), (entry) => entry.path);
  return [
    ...files(list(server.mods), (entry) => typeof entry.file === "string" ? `mods/${entry.file}` : null),
    ...files(list(server.overrides), (entry) => typeof entry.path === "string" ? `overrides/${entry.path}` : null),
  ];
}

/** The server files below one root, each with its name below that root. */
export function serverFilesIn(manifest: unknown, root: string): readonly NamedManifestFile[] {
  const prefix = `${root}/`;
  return serverFiles(manifest).flatMap((file) => file.path.startsWith(prefix) ? [{ ...file, name: file.path.slice(prefix.length) }] : []);
}

export function worldDataPaths(manifest: unknown): readonly string[] {
  const paths = record(record(manifest)?.server)?.world_data;
  return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string") : [];
}

/** Every file players get, by its path in the release. */
export function clientFiles(manifest: unknown): readonly ManifestFile[] {
  const value = record(manifest) ?? {};
  const client = record(value.client) ?? {};
  if (isV2(value)) return files(list(client.files), (entry) => entry.path);
  const toClient = (entry: Item) => typeof entry.file === "string" ? `client-mods/${entry.file}` : null;
  return [
    ...typeof client.sha256 === "string" ? files([client], () => "client.zip") : [],
    ...client.kind === "mod-set" ? files(list(client.mods), toClient) : [],
    ...files(list(client.addons), toClient),
  ];
}

/**
 * The game's own part. Schema 1 kept it at the top level; a loader that only
 * held a placeholder (no version, or the game's own name) is not a loader.
 */
export function manifestSpec(manifest: unknown): ManifestSpec {
  const value = record(manifest) ?? {};
  if (isV2(value)) return record(value.spec) ?? {};
  const loader = record(value.loader);
  const client = record(value.client) ?? {};
  const server = record(value.server) ?? {};
  const sources = Object.fromEntries([...list(server.mods), ...list(client.mods), ...list(client.addons)]
    .flatMap((entry) => typeof entry.source === "string" && typeof entry.sha256 === "string" ? [[entry.sha256, entry.source]] : []));
  return {
    ...(typeof value.minecraft_version === "string" ? { version: value.minecraft_version } : {}),
    ...(loader && loader.version != null && loader.type !== value.game ? { loader: { type: loader.type, version: loader.version } } : {}),
    ...(typeof record(value.runtime)?.image === "string" ? { runtime_image: record(value.runtime)?.image } : {}),
    ...(typeof client.kind === "string" ? { client_kind: client.kind } : {}),
    ...(Array.isArray(client.addons) ? { addons: client.addons } : {}),
    ...(record(value.mod_index) ? { mod_index: value.mod_index } : {}),
    ...(Object.keys(sources).length > 0 ? { sources } : {}),
  };
}

export function releaseManifestView(manifest: unknown, legacy: string | null): ReleaseManifestView {
  return {
    game: manifestGame(manifest, legacy),
    preset: manifestPreset(manifest),
    source: manifestSource(manifest),
    server_files: serverFiles(manifest),
    world_data: worldDataPaths(manifest),
    client_files: clientFiles(manifest),
    spec: manifestSpec(manifest),
  };
}

/** The modpack's client pack (`client.zip`) when the release names one. */
export function manifestClientPack(manifest: unknown): Readonly<{ sha256: string; bytes: number }> | null {
  const pack = clientFiles(manifest).find((file) => file.path === "client.zip");
  return pack ? { sha256: pack.sha256, bytes: pack.bytes } : null;
}

/** Code point order, as jq's sort: localeCompare would order the gate differently. */
function codePointOrder(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
const byPath = (a: ManifestFile, b: ManifestFile): number => codePointOrder(a.path, b.path);

/**
 * What the immutability gate compares (`manifest_gate` in release-manifest.jq):
 * the files and the game's spec, in either schema. mod_index and where a file
 * was fetched only describe the release.
 */
export function manifestGate(manifest: unknown, legacy: string | null): unknown {
  const { mod_index: _index, sources: _sources, ...spec } = manifestSpec(manifest);
  const addons = Array.isArray(spec.addons)
    ? { addons: spec.addons.map((addon) => {
      const { source: _source, ...rest } = (record(addon) ?? {}) as Record<string, unknown>;
      return rest;
    }).sort((a, b) => codePointOrder(String(a.file), String(b.file))) }
    : {};
  return {
    game: manifestGame(manifest, legacy),
    release: record(manifest)?.release ?? null,
    server_files: [...serverFiles(manifest)].sort(byPath),
    world_data: [...worldDataPaths(manifest)].sort(codePointOrder),
    client_files: [...clientFiles(manifest)].sort(byPath),
    spec: { ...spec, ...addons },
  };
}
