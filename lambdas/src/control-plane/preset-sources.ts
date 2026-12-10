import type { PresetSource } from "../../../contract/control-plane.ts";

/*
 * Where a preset came from (ADR-0116 section 3). A GitHub preset names its
 * repository and commit; a console preset names its digest, and its file is
 * kept under one key that every reader and writer builds here.
 */

export type { PresetSource };

/** The release bucket key of a console preset's file: one per game, preset and digest. */
export function panelPresetKey(gameId: string, presetId: string, digest: string): string {
  return `preset-sources/panel/${gameId}/${presetId}/${digest}.json`;
}

/** The one file that holds a console preset id for the revision that took it first. */
export function panelPresetClaimKey(gameId: string, presetId: string): string {
  return `preset-sources/panel/${gameId}/${presetId}/claim.json`;
}

/** The fields a console bundle older than `source` reads; only a GitHub preset has them. */
export function legacySourceFields(source: PresetSource): Readonly<{ repository?: string; commit?: string }> {
  return source.kind === "github-snapshot" ? { repository: source.repository, commit: source.commit } : {};
}
