/*
 * Release recovery for the preset catalog (ADR-0042): a release whose manifest
 * exists in S3 is published, whatever the catalog says. A catalog written
 * before this history was kept has forgotten releases that a world still runs.
 *
 * `releases` is oldest first: a build appends, and promotion offers only the
 * releases after a world's active one. Recovered releases are older than the
 * ones the catalog kept, so every list is ordered by its manifests' created_at;
 * a listed release without a manifest keeps its place at the front.
 *
 * Ported from the jq in scripts/aws-preset-catalog-builder.sh; the fixtures in
 * server/tests/fixtures/release-recovery/ hold that jq's output. The script
 * still reads each manifest through release-manifest.jq, the host's reader.
 */

type Json = Record<string, unknown>;

/** One manifest found under releases/<game>/<preset>/<release>/, already checked. */
export interface FoundRelease {
  readonly id: string;
  readonly release: string;
  readonly created_at: string;
  /** The catalog already lists this release. */
  readonly listed: boolean;
  /** `{source_commit}` for a Git source, `{revision}` for a console preset. */
  readonly revision: Json;
}

// jq orders strings by code point.
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function recover(preset: Json, found: readonly FoundRelease[]): Json {
  const manifests = found.filter((manifest) => manifest.id === preset.id);
  if (manifests.length === 0) return preset;
  const recovered = manifests.filter((manifest) => !manifest.listed)
    .map((manifest, index) => ({ manifest, index }))
    .sort((a, b) => byCodePoint(a.manifest.created_at, b.manifest.created_at) || a.index - b.index)
    .map(({ manifest }) => manifest);
  const created = new Map(manifests.map((manifest) => [manifest.release, manifest.created_at]));
  const kept = Array.isArray(preset.releases) ? (preset.releases as string[]) : [];
  const releases = [...kept, ...recovered.map((manifest) => manifest.release)]
    .map((release, index) => ({ release, index, at: created.get(release) ?? "" }))
    .sort((a, b) => byCodePoint(a.at, b.at) || a.index - b.index)
    .map(({ release }) => release);
  const result: Json = { ...preset, releases };
  if (recovered.length === 0) return result;
  const builtFrom = preset.built_from !== null && typeof preset.built_from === "object" ? { ...(preset.built_from as Json) } : {};
  for (const manifest of recovered) builtFrom[manifest.release] = { profile_digest: null, ...manifest.revision };
  result.built_from = builtFrom;
  const latest = preset.latest_release;
  result.latest_release = latest === null || latest === undefined || latest === false ? recovered[recovered.length - 1]?.release : latest;
  return result;
}

/** The catalog with every found release listed, each list ordered by created_at. */
export function recoverReleases<T extends { readonly presets: readonly Json[] }>(catalog: T, found: readonly FoundRelease[]): T {
  return { ...catalog, presets: catalog.presets.map((preset) => recover(preset, found)) };
}
