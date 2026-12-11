import type { Footprint } from "../domain/placement.ts";
import type { BuildView } from "./release-builds.ts";
import { panelPresetKey, type PresetSource } from "./preset-sources.ts";

export type PresetObservation = Readonly<{
  id: string;
  displayName: string;
  gameId: string;
  /** Where it came from; a GitHub preset's commit is the last change to its own folder. */
  source: PresetSource;
  profileDigest: string;
  releases: readonly string[];
  /** The newest published release, whatever revision it was built from. */
  latestRelease: string | null;
  /** The state of the build of the current revision (the profile digest), not of the releases. */
  buildStatus: "unbuilt" | "building" | "ready" | "failed";
  /** Releases built from an older revision than the current profile digest (ADR-0042). */
  olderReleases?: readonly string[];
  buildAvailable?: boolean;
  build?: BuildView;
  /** What a session of this preset is placed with, when it needs more than its game's (ADR-0054). */
  footprint?: Footprint;
}>;

type ObjectValue = Record<string, unknown>;

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const RELEASE = /^\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

function object(value: unknown): ObjectValue | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as ObjectValue : null;
}

type CatalogSource = Readonly<{ repository: string; commit: string }>;

/** Where a preset was materialized from, in the stored names: `repository`, `commit` and the snapshot. */
export type PresetSourceRecord = Readonly<{ repository: unknown; commit: unknown; snapshot: unknown }>;

function parseSource(value: unknown): CatalogSource | null {
  const source = object(value);
  if (source === null || typeof source.repository !== "string" || !source.repository.startsWith("https://github.com/")) return null;
  if (typeof source.commit !== "string" || !COMMIT.test(source.commit)) return null;
  return { repository: source.repository, commit: source.commit };
}

// Schema 3 (ADR-0116 section 3) records provenance on each preset as
// `{kind, origin, revision, snapshot}`. This reads the GitHub kind only: the
// one a build can be started from here.
function presetProvenance(value: unknown): PresetSourceRecord | null {
  const source = object(value);
  if (source?.kind !== "github-snapshot") return null;
  const snapshot = object(source.snapshot);
  if (snapshot === null || typeof snapshot.key !== "string" || typeof snapshot.sha256 !== "string" || !SHA256.test(snapshot.sha256)) return null;
  return { repository: source.origin, commit: source.revision, snapshot };
}

// A console preset: its revision is its digest, and its file sits under the
// one key its game, id and digest name.
function panelProvenance(value: unknown, gameId: string, presetId: string): PresetSource | null {
  const source = object(value);
  if (source?.kind !== "panel" || source.origin !== "panel") return null;
  if (typeof source.revision !== "string" || !SHA256.test(source.revision)) return null;
  const snapshot = object(source.snapshot);
  if (snapshot?.key !== panelPresetKey(gameId, presetId, source.revision) || typeof snapshot.sha256 !== "string" || !SHA256.test(snapshot.sha256)) return null;
  return { kind: "panel", revision: source.revision };
}

function githubSource(preset: ObjectValue, catalogSource: CatalogSource | null): PresetSource | null {
  const own = catalogSource === null ? presetProvenance(preset.source) : null;
  const source = catalogSource ?? (own === null ? null : parseSource(own));
  if (source === null) return null;
  const commit = preset.source_commit === undefined ? source.commit : preset.source_commit;
  if (typeof commit !== "string" || !COMMIT.test(commit)) return null;
  return { kind: "github-snapshot", repository: source.repository, commit };
}

/**
 * The source a preset of this catalog was materialized from: the catalog's
 * own in schema 2, the preset's in schema 3. Null when the catalog or the
 * preset does not name one.
 */
export function presetSourceRecord(value: unknown, presetId: string): PresetSourceRecord | null {
  const root = object(value);
  if (root?.schema_version === 2) {
    const source = object(root.source);
    return source === null ? null : { repository: source.repository, commit: source.commit, snapshot: source.snapshot };
  }
  if (root?.schema_version !== 3 || !Array.isArray(root.presets)) return null;
  const preset = root.presets.map(object).find((candidate) => candidate?.id === presetId);
  const source = object(preset?.source);
  // A console preset's origin is `panel` and its revision its digest.
  if (source?.kind === "panel") return { repository: "panel", commit: source.revision, snapshot: source.snapshot };
  return preset ? presetProvenance(preset.source) : null;
}

function parseReleases(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((release) => typeof release === "string" && RELEASE.test(release))) return null;
  const releases = value as string[];
  return new Set(releases).size === releases.length ? releases : null;
}

// `built_from` records the profile digest and source commit each release was
// built from (a console preset records its `revision` instead of a commit).
// A release whose digest is not the entry's own is older. A null
// digest is a release recovered without its revision: older by definition.
// Absent for a legacy entry, whose releases all belong to the current digest.
function parseOlderReleases(value: unknown, releases: readonly string[], digest: string): string[] | null {
  if (value === undefined) return [];
  const builtFrom = object(value);
  if (builtFrom === null) return null;
  const older: string[] = [];
  for (const [release, revision] of Object.entries(builtFrom)) {
    const record = object(revision);
    if (!releases.includes(release) || record === null) return null;
    if (record.profile_digest !== null && (typeof record.profile_digest !== "string" || !SHA256.test(record.profile_digest))) return null;
    const fromCommit = typeof record.source_commit === "string" && COMMIT.test(record.source_commit);
    const fromRevision = typeof record.revision === "string" && SHA256.test(record.revision);
    if (fromCommit === fromRevision) return null;
    if (record.profile_digest !== digest) older.push(release);
  }
  return releases.filter((release) => older.includes(release));
}

// Absent is no footprint of its own; anything present must be a whole one.
function parseFootprint(value: unknown): Footprint | undefined | null {
  if (value === undefined) return undefined;
  const footprint = object(value);
  if (footprint === null || Object.keys(footprint).some((key) => key !== "memory_mib" && key !== "cores")) return null;
  const { memory_mib: memoryMiB, cores } = footprint;
  if (typeof memoryMiB !== "number" || !Number.isInteger(memoryMiB) || memoryMiB <= 0) return null;
  if (typeof cores !== "number" || !(cores > 0)) return null; // NOSONAR NaN is a number and must fail too
  return { memoryMiB, cores };
}

type BuildFields = Pick<PresetObservation, "releases" | "latestRelease" | "buildStatus" | "olderReleases">;

function parseBuild(preset: Readonly<Record<string, unknown>>, digest: string): BuildFields | null {
  const status = preset.build_status;
  if (status !== "unbuilt" && status !== "building" && status !== "ready" && status !== "failed") return null;
  const latestRelease = preset.latest_release;
  if (latestRelease !== null && (typeof latestRelease !== "string" || !RELEASE.test(latestRelease))) return null;
  const releases = parseReleases(preset.releases);
  if (releases === null) return null;
  if (status === "ready" && (latestRelease === null || !releases.includes(latestRelease))) return null;
  if (status !== "ready" && latestRelease !== null && !releases.includes(latestRelease)) return null;
  const olderReleases = parseOlderReleases(preset.built_from, releases, digest);
  if (olderReleases === null) return null;
  return { releases, latestRelease, buildStatus: status, olderReleases };
}

function parsePreset(candidate: unknown, catalogSource: CatalogSource | null, gameId: string, ids: ReadonlySet<string>): PresetObservation | null {
  const preset = object(candidate);
  if (preset === null || typeof preset.id !== "string" || !ID.test(preset.id) || ids.has(preset.id)) return null;
  const source = catalogSource === null && object(preset.source)?.kind === "panel"
    ? panelProvenance(preset.source, gameId, preset.id)
    : githubSource(preset, catalogSource);
  if (source === null) return null;
  if (typeof preset.display_name !== "string" || preset.display_name.length < 1 || preset.display_name.length > 80) return null;
  if (typeof preset.profile_digest !== "string" || !SHA256.test(preset.profile_digest)) return null;
  const build = parseBuild(preset, preset.profile_digest);
  if (build === null) return null;
  const footprint = parseFootprint(preset.footprint);
  if (footprint === null) return null;
  return {
    id: preset.id,
    displayName: preset.display_name,
    gameId,
    source,
    profileDigest: preset.profile_digest,
    ...build,
    ...(footprint === undefined ? {} : { footprint }),
  };
}

/** A release of this preset built from an older revision than the current profile digest. */
export function isOlderRevision(preset: Pick<PresetObservation, "olderReleases">, release: string): boolean {
  return preset.olderReleases?.includes(release) ?? false;
}

/**
 * Whether a world that exists may use a published release: start, restore and
 * promote (ADR-0042). A release of an older revision stays usable while the
 * current revision is not built, exactly as it was before the digest changed.
 */
export function usableByExistingWorld(preset: Pick<PresetObservation, "releases" | "buildStatus" | "olderReleases">, release: string): boolean {
  return preset.releases.includes(release) && (preset.buildStatus === "ready" || isOlderRevision(preset, release));
}

/** Whether a new world or a new wipe may open on a release: only one built from the current revision. */
export function usableByNewWipe(preset: Pick<PresetObservation, "releases" | "olderReleases">, release: string): boolean {
  return preset.releases.includes(release) && !isOlderRevision(preset, release);
}

// Catalog documents are produced by the reviewed AWS builder, but they are
// still storage input to the control plane. Parse them as hostile data: one
// malformed game catalog is omitted rather than turning its arbitrary shape
// into worlds somebody can start.
export function parsePresetCatalog(value: unknown, expectedGameId: string): readonly PresetObservation[] | null {
  const root = object(value);
  if ((root?.schema_version !== 2 && root?.schema_version !== 3) || root.game !== expectedGameId) return null;
  // Schema 2 has one source for the catalog; schema 3 has one per preset and none at the top.
  const source = root.schema_version === 2 ? parseSource(root.source) : null;
  if ((root.schema_version === 2 ? source === null : root.source !== undefined) || !Array.isArray(root.presets)) return null;

  const result: PresetObservation[] = [];
  const ids = new Set<string>();
  for (const candidate of root.presets) {
    const preset = parsePreset(candidate, source, expectedGameId, ids);
    if (preset === null) return null;
    ids.add(preset.id);
    result.push(preset);
  }
  return result;
}
