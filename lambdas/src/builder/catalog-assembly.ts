/*
 * The run's own catalog (catalog schema 3, ADR-0116 section 3): one entry per
 * preset directory of the snapshot, each with the source it was materialized
 * from. The script hashes each directory; this file checks and builds.
 *
 * Ported from the jq in scripts/aws-preset-catalog-builder.sh; the fixtures in
 * server/tests/fixtures/catalog-assembly/ hold that jq's output.
 */

import { displayNameShape, presetEnvelopeShape, presetGame } from "../domain/preset-reader.ts";

type Json = Record<string, unknown>;

export interface SnapshotSource {
  readonly kind: string;
  readonly origin: string;
  readonly revision: string;
  readonly snapshotKey: string;
  readonly snapshotSha256: string;
}

/** One preset directory: its id, the digest of its files, and profile.json (undefined when it does not parse). */
export interface PresetDirectory {
  readonly id: string;
  readonly digest: string;
  readonly profile: unknown;
}

export type AssemblyResult =
  | { readonly kind: "assembled"; readonly game: string; readonly catalog: Json }
  | { readonly kind: "refused"; readonly error: string };

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
// jq's `a // b`: b when a is null, false or missing.
const missing = (value: unknown) => value === null || value === undefined || value === false;

function commitOf(source: SnapshotSource, sourceRevisions: unknown, id: string): { readonly commit: unknown } | { readonly error: string } {
  if (sourceRevisions === undefined) return { commit: source.revision };
  const commit = isObject(sourceRevisions) ? sourceRevisions[id] : undefined;
  if (missing(commit)) return { error: `missing profile source revision: ${id}` };
  return { commit: typeof commit === "string" ? commit : JSON.stringify(commit) };
}

function catalogEntry(id: string, digest: string, preset: Json, source: SnapshotSource, commit: unknown): Json {
  // ADR-0054: a preset may need more than its game's footprint (a heavy modpack).
  return {
    id, display_name: preset.display_name, profile_digest: digest, build_status: "unbuilt", releases: [], latest_release: null,
    ...(source.kind === "panel" ? {} : { source_commit: commit }),
    ...(missing(preset.footprint) ? {} : { footprint: preset.footprint }),
  };
}

/**
 * `sourceRevisions` is profiles/.source-revisions.json when the snapshot has
 * it: each preset's own last commit. Without it a preset takes the snapshot's.
 */
export function assembleCatalog(directories: readonly PresetDirectory[], source: SnapshotSource, legacyGame: string,
  sourceRevisions: unknown): AssemblyResult {
  if (directories.length === 0) return { kind: "refused", error: "repository contains no profiles" };
  let game: string | undefined;
  const entries: Json[] = [];
  for (const { id, digest, profile } of directories) {
    // The envelope only (ADR-0116); the release builder checks the game's spec.
    if (!presetEnvelopeShape(profile, legacyGame, id) || !displayNameShape((profile as Json).display_name)) {
      return { kind: "refused", error: `invalid profile metadata: ${id}` };
    }
    const preset = profile as Json;
    const profileGame = presetGame(preset, legacyGame) as string;
    if (game === undefined) game = profileGame;
    else if (profileGame !== game) return { kind: "refused", error: "one configuration repository cannot mix games" };
    const resolved = commitOf(source, sourceRevisions, id);
    if ("error" in resolved) return { kind: "refused", error: resolved.error };
    entries.push(catalogEntry(id, digest, preset, source, resolved.commit));
  }
  const catalogSource = {
    kind: source.kind, origin: source.origin, revision: source.revision,
    snapshot: { key: source.snapshotKey, sha256: source.snapshotSha256 },
  };
  return {
    kind: "assembled",
    game: game as string,
    catalog: { schema_version: 3, game, presets: entries.map((entry) => ({ ...entry, source: catalogSource })) },
  };
}
