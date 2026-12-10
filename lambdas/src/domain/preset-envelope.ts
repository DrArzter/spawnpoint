/*
 * A preset file's envelope (ADR-0116 section 1): the part every game has. It
 * mirrors `preset_game` and `preset_envelope_shape` in server/scripts/preset.jq;
 * the catalog builder reads presets through this file.
 */

type Json = Readonly<Record<string, unknown>>;

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ICON = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const V2_KEYS = new Set(["schema_version", "game", "id", "display_name", "icon", "footprint", "spec"]);
const FOOTPRINT_KEYS = new Set(["memory_mib", "cores"]);

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isV2 = (preset: Json) => preset.schema_version === 2;
const idShape = (value: unknown) => typeof value === "string" && ID.test(value);

/** A schema 1 file without `game` is the legacy game; a schema 2 file names its game. */
export function presetGame(preset: unknown, legacyGame: string): unknown {
  if (!isObject(preset)) return undefined;
  if (isV2(preset)) return preset.game;
  return preset.game === null || preset.game === undefined || preset.game === false ? legacyGame : preset.game;
}

/** At most 80 characters, counted in code points as jq counts them. */
export function displayNameShape(value: unknown): boolean {
  return typeof value === "string" && value.length > 0 && [...value].length <= 80;
}

function footprintShape(value: unknown): boolean {
  return isObject(value) && Object.keys(value).every((key) => FOOTPRINT_KEYS.has(key))
    && typeof value.memory_mib === "number" && Number.isInteger(value.memory_mib) && value.memory_mib > 0
    && typeof value.cores === "number" && value.cores > 0;
}

/** The envelope's rules for the file in `profiles/<directoryId>/profile.json`. */
export function presetEnvelopeShape(preset: unknown, legacyGame: string, directoryId: string): boolean {
  if (!isObject(preset)) return false;
  if (!idShape(presetGame(preset, legacyGame)) || !idShape(preset.id) || preset.id !== directoryId) return false;
  // Schema 1 needed display_name only in the catalog, which checks it itself.
  if ((isV2(preset) || "display_name" in preset) && !displayNameShape(preset.display_name)) return false;
  if ("footprint" in preset && !footprintShape(preset.footprint)) return false;
  if (!isV2(preset)) return preset.schema_version === 1;
  return Object.keys(preset).every((key) => V2_KEYS.has(key))
    && typeof preset.game === "string"
    && (!("icon" in preset) || (typeof preset.icon === "string" && ICON.test(preset.icon)))
    && isObject(preset.spec);
}
