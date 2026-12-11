import { createHash } from "node:crypto";
import { schemaErrors } from "../domain/json-schema.ts";
import type { GameModule } from "./game-modules.ts";
import { panelPresetKey } from "./preset-sources.ts";

/*
 * A preset made in the console (ADR-0116 section 4). The API checks the
 * envelope and the game's spec, writes the file once under the key its game,
 * id and digest name, and asks the catalog builder to publish it. A console
 * preset never changes: an edit is a new revision.
 */

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export type PanelPreset = Readonly<{ gameId: string; id: string; digest: string; key: string; bytes: string }>;

export type PanelPresetResult = Readonly<{ preset: PanelPreset } | { errors: readonly string[] }>;

/** The file a console preset is stored as, or what is wrong with the request. */
export function panelPreset(module: GameModule, input: Readonly<Record<string, unknown>>): PanelPresetResult {
  const errors: string[] = [];
  for (const key of Object.keys(input)) if (!["id", "displayName", "spec"].includes(key)) errors.push(`${key}: not allowed`);
  const { id, displayName, spec } = input;
  if (typeof id !== "string" || !ID.test(id)) errors.push("id: must be lowercase letters, digits and hyphens, at most 32");
  if (typeof displayName !== "string" || [...displayName].length < 1 || [...displayName].length > 80) errors.push("displayName: must be 1 to 80 characters");
  if (module.presetSchema === null) errors.push("game: has no presets");
  else errors.push(...schemaErrors(spec, module.presetSchema, "spec"));
  if (errors.length > 0) return { errors };
  const document = { schema_version: 2, game: module.id, id, display_name: displayName, spec };
  const bytes = `${JSON.stringify(document)}\n`;
  const digest = createHash("sha256").update(bytes).digest("hex");
  return { preset: { gameId: module.id, id: id as string, digest, key: panelPresetKey(module.id, id as string, digest), bytes } };
}

/** What the catalog builder is asked to publish: the build source fields, named for a console preset. */
export function panelPublishInput(preset: PanelPreset) {
  return {
    configSourceKind: "panel" as const,
    configRepositoryUrl: "panel",
    configCommit: preset.digest,
    configSourceKey: preset.key,
    configSourceSha256: preset.digest,
  };
}
