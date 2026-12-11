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
 * server/tests/fixtures/release-recovery/ hold that jq's output. A manifest is
 * read through control-plane/release-manifest.ts, which
 * server/tests/fixtures/release-manifest holds to the host's jq reader.
 */

import { manifestGame, manifestPreset, manifestSource } from "../control-plane/release-manifest.ts";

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
const byCodePoint = (a: string, b: string) => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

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
  result.latest_release = latest === null || latest === undefined || latest === false ? recovered.at(-1)?.release : latest;
  return result;
}

/** The catalog with every found release listed, each list ordered by created_at. */
export function recoverReleases<T extends { readonly presets: readonly Json[] }>(catalog: T, found: readonly FoundRelease[]): T {
  return { ...catalog, presets: catalog.presets.map((preset) => recover(preset, found)) };
}

/** A manifest key of the S3 listing that may name a forgotten release. */
export interface ReleaseCandidate {
  readonly key: string;
  readonly id: string;
  readonly release: string;
  readonly listed: boolean;
}

/**
 * The manifests under releases/<game>/ that belong to a preset of the catalog,
 * in listing order. `listing` is `aws s3api list-objects-v2` output; undefined
 * when it is not one.
 */
export function releaseCandidates(catalog: { readonly presets: readonly Json[] }, listing: unknown, game: string): ReleaseCandidate[] | undefined {
  if (listing === null || typeof listing !== "object" || Array.isArray(listing)) return undefined;
  const contents = (listing as Json).Contents ?? [];
  if (!Array.isArray(contents)) return undefined;
  const key = new RegExp(String.raw`^releases/${game}/([a-z0-9][a-z0-9-]{0,31})/([0-9]+\.[0-9]+)/manifest\.json$`);
  const known = new Set(catalog.presets.flatMap((preset) =>
    Array.isArray(preset.releases) ? preset.releases.map((release) => `${String(preset.id)}/${String(release)}`) : []));
  const ids = new Set(catalog.presets.map((preset) => preset.id));
  return contents.flatMap((object): ReleaseCandidate[] => {
    const name = object !== null && typeof object === "object" ? (object as Json).Key : undefined;
    const match = typeof name === "string" ? key.exec(name) : null;
    if (match === null || !ids.has(match[1])) return [];
    const [, id = "", release = ""] = match;
    return [{ key: name as string, id, release, listed: known.has(`${id}/${release}`) }];
  });
}

/** The release a candidate's manifest proves, or undefined when the manifest does not match it. */
export function foundRelease(candidate: ReleaseCandidate, manifest: unknown, game: string, legacyGame: string): FoundRelease | undefined {
  const source = manifestSource(manifest);
  const revision = source?.revision;
  // A Git commit, or a console preset's digest (ADR-0116).
  const shape = source?.kind === "panel" ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/;
  const value = manifest as Json;
  if (typeof revision !== "string" || !shape.test(revision)) return undefined;
  if (manifestGame(manifest, legacyGame) !== game || value.release !== candidate.release || manifestPreset(manifest) !== candidate.id) return undefined;
  if (typeof value.created_at !== "string") return undefined;
  return {
    id: candidate.id, release: candidate.release, created_at: value.created_at, listed: candidate.listed,
    revision: source?.kind === "panel" ? { revision } : { source_commit: revision },
  };
}
