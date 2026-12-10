/*
 * The versions a game's preset may name (ADR-0116 section 2). A game module
 * declares where they come from on its preset schema's version field
 * (`x-version-list`); the console builds the preset form from that list.
 */

export type VersionList = Readonly<{ kind: "mojang"; url: string; types: readonly string[] }>;

export type GameVersion = Readonly<{ id: string; releasedAt: string }>;

/** Reads a document by URL; an adapter fetches and caches it. */
export type VersionDocuments = Readonly<{ read(url: string): Promise<unknown> }>;

const record = (value: unknown): Readonly<Record<string, unknown>> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null;

/** The list a preset schema declares on spec.version, or null when it declares none. */
export function versionListOf(schema: unknown, gameId: string): VersionList | null {
  const declared = record(record(record(record(schema)?.properties)?.version)?.["x-version-list"]);
  if (declared === null) return null;
  const { kind, url, types } = declared;
  if (kind !== "mojang" || typeof url !== "string" || !url.startsWith("https://")
    || !Array.isArray(types) || types.length === 0 || !types.every((type) => typeof type === "string")) {
    throw new Error(`${gameId} preset schema declares an invalid version list`);
  }
  return { kind, url, types };
}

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

export async function gameVersions(list: VersionList, documents: VersionDocuments): Promise<readonly GameVersion[]> {
  return mojangVersions(await documents.read(list.url), list.types);
}
