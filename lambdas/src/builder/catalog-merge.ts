/*
 * The preset catalog merge (ADR-0042, ADR-0116): a run's fresh catalog takes
 * the release history of the published one. A catalog holds presets of several
 * sources; a run owns only its own, and a preset id names one preset, so a run
 * never takes an id that another source holds.
 *
 * Ported from the jq in scripts/aws-preset-catalog-builder.sh; the fixtures in
 * server/tests/fixtures/catalog-merge/ hold that jq's output.
 */

type Json = Record<string, unknown>;

export interface CatalogSource {
  readonly kind: string;
  readonly origin: string;
  readonly revision: string;
}

export interface CatalogPreset extends Json {
  readonly id: string;
}

export interface Catalog extends Json {
  readonly presets: readonly CatalogPreset[];
}

export type MergeResult =
  | { readonly kind: "merged"; readonly catalog: Catalog }
  | { readonly kind: "taken"; readonly ids: readonly string[] };

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const source = (preset: Json) => (isObject(preset.source) ? preset.source : undefined);
// jq's `a // b`: b when a is null, false or missing.
const or = <T>(value: unknown, fallback: T) => (value === null || value === undefined || value === false ? fallback : value);

/**
 * A catalog of schema 2 keeps one source at its top for every preset. Each of
 * its presets takes that source as its own, in the schema 3 shape, so a run of
 * another source keeps them and the catalog it writes still says where they
 * came from.
 */
export function withOwnSources(published: Json): Json {
  const top = isObject(published.source) ? published.source : undefined;
  const origin = top?.origin ?? top?.repository;
  if (top === undefined || typeof origin !== "string" || !Array.isArray(published.presets)) return published;
  const held: Json = {
    kind: typeof top.kind === "string" ? top.kind : "github-snapshot",
    origin,
    revision: top.revision ?? top.commit ?? null,
    ...(isObject(top.snapshot) ? { snapshot: top.snapshot } : {}),
  };
  return { ...published, presets: published.presets.map((preset) => (isObject(preset) && source(preset) === undefined ? { ...preset, source: held } : preset)) };
}

/**
 * The published presets this run does not own: those of another source and,
 * for a console (panel) run, those whose ids are not in the run. A preset
 * without any source belongs to a repository run; a console run never owns it.
 */
export function otherSourcePresets(published: Json, run: Catalog, runSource: CatalogSource): Json[] {
  const runIds = new Set(run.presets.map((preset) => preset.id));
  const presets = Array.isArray(published.presets) ? published.presets.filter(isObject) : [];
  return presets.filter((preset) => {
    const held = source(preset);
    if (held === undefined) return runSource.kind === "panel";
    return held.kind !== runSource.kind || held.origin !== runSource.origin
      || (runSource.kind === "panel" && !runIds.has(preset.id as string));
  });
}

function carryHistory(fresh: CatalogPreset, published: Json, hasRevisions: boolean): CatalogPreset {
  const presets = Array.isArray(published.presets) ? published.presets.filter(isObject) : [];
  const previous = presets.find((preset) => preset.id === fresh.id);
  if (previous === undefined) return fresh;
  const releases = or(previous.releases, previous.latest_release === null || previous.latest_release === undefined ? [] : [previous.latest_release]) as string[];
  const previousSource = source(previous);
  const publishedSource = isObject(published.source) ? published.source : undefined;
  const previousCommit = or(previous.source_commit, or(previousSource?.revision, publishedSource?.commit ?? null));
  const recorded = or(previous.built_from, {}) as Json;
  const builtFrom: Json = {};
  for (const release of releases) {
    builtFrom[release] = or(recorded[release], previousSource?.kind === "panel"
      ? { profile_digest: previous.profile_digest ?? null, revision: previousSource.revision ?? null }
      : { profile_digest: previous.profile_digest ?? null, source_commit: previousCommit });
  }
  const merged: Json = { ...fresh, releases, latest_release: previous.latest_release ?? null };
  if (Object.keys(builtFrom).length > 0) merged.built_from = builtFrom;
  if (same(previous.profile_digest, fresh.profile_digest)) {
    if (source(fresh)?.kind !== "panel") merged.source_commit = hasRevisions ? (fresh.source_commit ?? null) : previousCommit;
    merged.build_status = previous.build_status ?? null;
  }
  return merged as CatalogPreset;
}

// jq's `==` on the digests, which are strings or missing (null).
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

/**
 * Merges the published catalog into the run's catalog. `hasRevisions` says the
 * snapshot records each preset's own last commit (profiles/.source-revisions.json);
 * without it an unchanged preset keeps the commit it was published with.
 */
export function mergeCatalog(run: Catalog, schema2OrLater: Json, runSource: CatalogSource, hasRevisions: boolean): MergeResult {
  const published = withOwnSources(schema2OrLater);
  const others = otherSourcePresets(published, run, runSource);
  const otherIds = new Set(others.map((preset) => preset.id));
  const taken = run.presets.map((preset) => preset.id).filter((id) => otherIds.has(id));
  if (taken.length > 0) return { kind: "taken", ids: taken };
  return {
    kind: "merged",
    catalog: { ...run, presets: [...run.presets.map((preset) => carryHistory(preset, published, hasRevisions)), ...others as CatalogPreset[]] },
  };
}

/**
 * The releases of each preset that the published catalog lists and the written one does not (ADR-0119): a preset
 * removed from its repository leaves the catalog, and its releases are offered to retirement.
 */
export function droppedReleases(published: unknown, written: unknown): readonly Readonly<{ presetId: string; release: string }>[] {
  const presetsOf = (catalog: unknown) => (isObject(catalog) && Array.isArray(catalog.presets) ? catalog.presets.filter(isObject) : []);
  const kept = new Set(presetsOf(written).map((preset) => preset.id));
  return presetsOf(published)
    .filter((preset) => typeof preset.id === "string" && !kept.has(preset.id))
    .flatMap((preset) => (Array.isArray(preset.releases) ? preset.releases : [])
      .filter((release): release is string => typeof release === "string")
      .map((release) => ({ presetId: preset.id as string, release })));
}
