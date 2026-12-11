/*
 * The preset reader (ADR-0116). A preset file (profile.json) is schema 2, an
 * envelope and the game's spec, or schema 1, the older Minecraft-shaped file.
 * The builders read every preset through this file: the envelope, the game's
 * spec, and schema 1's own rules. The schema 1 branch goes away when no preset
 * repository has a schema 1 file.
 *
 * It replaces server/scripts/preset.jq; server/tests/fixtures/preset-envelope
 * and server/tests/fixtures/preset/reader-cases.json hold that jq's answers.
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

/**
 * The release block of a game's manifest (server/games/<id>/game.json): how a
 * schema 1 file names its version and which loaders and resolvers it allows.
 */
export interface GameRelease {
  readonly version_field?: string;
  readonly loader_versioned?: boolean;
  readonly loader_types?: readonly string[];
  readonly bare_loader_types?: readonly string[];
  readonly runtime_image_required?: boolean;
  readonly resolvers?: readonly string[];
  readonly side_lists?: boolean;
  readonly addons?: boolean;
}

const RUNTIME_IMAGE = /^[A-Za-z0-9._/-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$/;
const absent = (value: unknown) => value === null || value === undefined;
// jq's `a // b`: b when a is null, false or missing.
const or = (value: unknown, fallback: unknown) => (absent(value) || value === false ? fallback : value);
const text = (value: unknown) => typeof value === "string" && value.length > 0;
// A field of an object, null when missing; undefined when the parent is neither null nor an object (jq stops there).
function field(parent: unknown, key: string): unknown {
  if (absent(parent)) return null;
  if (!isObject(parent)) return undefined;
  return parent[key] ?? null;
}

/**
 * The game's spec. Schema 1 keeps it at the top level: the version under the
 * game's own field name, a loader every game had to fill, runtime.image, and
 * mods with null for a field it does not use. A loader that is the game itself
 * or a bare loader (vanilla) is no loader.
 */
export function presetSpec(preset: Json, release: GameRelease): unknown {
  if (isV2(preset)) return preset.spec ?? null;
  const loader = preset.loader as Json | null | undefined;
  const loaderType = or(field(loader, "type"), null);
  const runtimeImage = or(field(preset.runtime, "image"), null);
  const mods = preset.mods;
  return {
    version: preset[release.version_field ?? ""] ?? null,
    ...(loaderType !== null && release.loader_versioned === true && !(release.bare_loader_types ?? []).includes(loaderType as string)
      ? { loader: { type: field(loader, "type"), version: field(loader, "version") } } : {}),
    ...(runtimeImage !== null ? { runtime_image: field(preset.runtime, "image") } : {}),
    ...(or(field(mods, "source"), null) !== null
      ? { mods: Object.fromEntries(Object.entries(mods as Json).filter(([, value]) => value !== null)) } : {}),
  };
}

function loaderVersionFits(release: GameRelease, bare: boolean, loaderVersion: unknown): boolean {
  if (bare) return loaderVersion === null || text(loaderVersion);
  return release.loader_versioned === true ? text(loaderVersion) : loaderVersion === null;
}

/** Schema 1's own rules: the loader a game had to fill and the mod fields it allowed. Schema 2 has the game's schema. */
export function presetV1Shape(preset: Json, release: GameRelease): boolean {
  const { loader, runtime, mods } = preset;
  // jq stops with an error on a field of a scalar; the file is refused.
  if ([loader, runtime, mods].some((part) => !absent(part) && !isObject(part))) return false;
  const loaderType = field(loader, "type");
  const loaderVersion = field(loader, "version");
  const bare = loaderType !== null && (release.bare_loader_types ?? []).includes(loaderType as string);
  const image = field(runtime, "image");
  const source = field(mods, "source");
  const resolver = or(field(mods, "resolver"), null);
  const serverOnly = field(mods, "server_only");
  const clientOnly = field(mods, "client_only");
  const addons = field(mods, "addons");
  return text(preset[release.version_field ?? ""])
    && (release.loader_types ?? []).includes(loaderType as string)
    && loaderVersionFits(release, bare, loaderVersion)
    && (release.runtime_image_required === true || "runtime" in preset
      ? typeof image === "string" && RUNTIME_IMAGE.test(image) : true)
    && (source === null || text(source))
    && (resolver === null || (typeof resolver === "string" && (release.resolvers ?? []).includes(resolver)))
    && (source !== null || resolver === null)
    && [serverOnly, clientOnly].every((value) => value === null || text(value))
    && (or(or(serverOnly, clientOnly), null) === null
      || (release.side_lists === true && source !== null && or(resolver, "curseforge-files") === "curseforge-files"))
    && (addons === null || (text(addons) && release.addons === true && !bare && resolver === "curseforge-modpack"));
}

/** The envelope and, for a schema 1 file, schema 1's own rules. The spec's schema is checked apart (json-schema.ts). */
export function presetShape(preset: unknown, legacyGame: string, directoryId: string, release: GameRelease): boolean {
  return presetEnvelopeShape(preset, legacyGame, directoryId) && (isV2(preset as Json) || presetV1Shape(preset as Json, release));
}
