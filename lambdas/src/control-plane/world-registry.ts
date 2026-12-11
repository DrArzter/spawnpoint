import type { SettingValue } from "./game-settings.ts";
import { checkWhitelist } from "./whitelist.ts";
import { findGameModule } from "./game-modules.ts";
import { configPathValid, type WorldConfigFile, type WorldConfigFiles } from "./world-config.ts";
import { usableByNewWipe, type PresetObservation } from "./preset-catalog.ts";
import { type PresetSource } from "./preset-sources.ts";

export type GenerationSource =
  | Readonly<{ kind: "preset" }>
  | Readonly<{ kind: "backup"; key: string; checksum: string; generationId: string }>;

export type WorldGeneration = Readonly<{
  id: string;
  release: string;
  createdAt: string;
  source: GenerationSource;
}>;

export type ClosedWorldGeneration = WorldGeneration & Readonly<{ closedAt: string }>;

/** The whitelist a world keeps (ADR-0066), and who changed it last. It outlives wipes. */
export type WorldWhitelist = Readonly<{
  names: readonly string[];
  updatedAt: string;
  updatedBy: Readonly<{ identityId: string; displayName: string }>;
}>;

/** The game settings a world sets (ADR-0064), and who set them last. They outlive wipes. */
export type WorldGameSettings = Readonly<{
  values: Readonly<Record<string, SettingValue>>;
  updatedAt: string;
  updatedBy: Readonly<{ identityId: string; displayName: string }>;
}>;

export type WorldRecord = Readonly<{
  worldId: string;
  gameId: string;
  displayName: string;
  status: "active" | "archived";
  placement: "configured" | "fleet";
  connectivity: "zerotier" | "raw" | "route53";
  auth?: "game" | "external";
  /** Keep a launched host stopped for this world between sessions (ADR-0048). Absent: cold. */
  warm?: true;
  /** Launch this world's host On-Demand even where Spot is allowed (ADR-0102). Absent: Spot where allowed. */
  onDemand?: true;
  preset: Readonly<{
    id: string;
    source: PresetSource;
    profileDigest: string;
  }>;
  currentGeneration: WorldGeneration;
  previousGenerations: readonly ClosedWorldGeneration[];
  gameSettings?: WorldGameSettings;
  /** Absent: Spawnpoint does not keep this world's whitelist. Empty: nobody may join. */
  whitelist?: WorldWhitelist;
  /** The config files the world keeps its own version of (ADR-0093), by path. They outlive wipes. */
  configFiles?: WorldConfigFiles;
}>;

type ObjectValue = Record<string, unknown>;
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const GENERATION_ID = /^gen-[0-9a-f]{32}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const RELEASE = /^\d+\.\d+$/;
const SETTING_ID = /^[a-z][a-z0-9_]{0,31}$/;
const BACKUP_KEY = /^worlds\/[a-z0-9][a-z0-9-]{0,31}\/archives\/[A-Za-z0-9._-]+\.tar\.zst$/;

function object(value: unknown): ObjectValue | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as ObjectValue : null;
}

// The record keeps any scalar a setting may hold; whether a value is valid for
// its game is checked where it is written (game-settings.ts) and again on the
// host. A record with anything else in it is not a world record.
function parseGameSettings(value: unknown): WorldGameSettings | null {
  const root = object(value);
  const values = object(root?.values);
  const by = object(root?.updated_by);
  if (
    root === null || values === null || by === null ||
    typeof root.updated_at !== "string" || Number.isNaN(Date.parse(root.updated_at)) ||
    typeof by.identity_id !== "string" || by.identity_id.length === 0 ||
    typeof by.display_name !== "string" ||
    Object.entries(values).some(([id, setting]) => !SETTING_ID.test(id) || !(
      typeof setting === "boolean" || (typeof setting === "number" && Number.isFinite(setting)) ||
      (typeof setting === "string" && setting.length <= 200)))
  ) return null;
  return {
    values: values as Record<string, SettingValue>,
    updatedAt: root.updated_at,
    updatedBy: { identityId: by.identity_id, displayName: by.display_name },
  };
}

export function withGameSettings(record: WorldRecord, gameSettings: WorldGameSettings): WorldRecord {
  return { ...record, gameSettings };
}

// A stored whitelist is held to its game's rules; a game that keeps none has no valid list.
function parseWhitelist(value: unknown, gameId: unknown): WorldWhitelist | null {
  const rules = typeof gameId === "string" ? findGameModule(gameId)?.whitelistRules ?? null : null;
  if (rules === null) return null;
  const root = object(value);
  const by = object(root?.updated_by);
  const check = checkWhitelist(root?.names, rules);
  if (
    root === null || by === null || !check.ok ||
    typeof root.updated_at !== "string" || Number.isNaN(Date.parse(root.updated_at)) ||
    typeof by.identity_id !== "string" || by.identity_id.length === 0 || typeof by.display_name !== "string"
  ) return null;
  return { names: check.names, updatedAt: root.updated_at, updatedBy: { identityId: by.identity_id, displayName: by.display_name } };
}

// Stored config files are held to their game's rules; a game that allows none has no valid set.
function parseConfigFiles(value: unknown, gameId: unknown): WorldConfigFiles | null {
  const rules = typeof gameId === "string" ? findGameModule(gameId)?.configFileRules ?? null : null;
  const root = object(value);
  if (rules === null || root === null) return null;
  const files: Record<string, WorldConfigFile> = {};
  for (const [path, entry] of Object.entries(root)) {
    const file = object(entry);
    const by = object(file?.updated_by);
    if (
      !configPathValid(path, rules) || file === null || by === null ||
      typeof file.sha256 !== "string" || !SHA256.test(file.sha256) ||
      typeof file.bytes !== "number" || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || file.bytes > rules.maxBytes ||
      (file.base_sha256 !== null && (typeof file.base_sha256 !== "string" || !SHA256.test(file.base_sha256))) ||
      typeof file.updated_at !== "string" || Number.isNaN(Date.parse(file.updated_at)) ||
      typeof by.identity_id !== "string" || by.identity_id.length === 0 || typeof by.display_name !== "string"
    ) return null;
    files[path] = {
      sha256: file.sha256, bytes: file.bytes, baseSha256: file.base_sha256 as string | null, updatedAt: file.updated_at,
      updatedBy: { identityId: by.identity_id, displayName: by.display_name },
    };
  }
  return files;
}

export function withConfigFiles(record: WorldRecord, configFiles: WorldConfigFiles): WorldRecord {
  const { configFiles: _previous, ...rest } = record;
  return Object.keys(configFiles).length === 0 ? rest : { ...rest, configFiles };
}

export function withWhitelist(record: WorldRecord, whitelist: WorldWhitelist): WorldRecord {
  return { ...record, whitelist };
}

export function worldIdForName(gameId: string, displayName: string, worldUuid: string): string {
  if (!ID.test(gameId) || !/^[0-9a-f-]{36}$/.test(worldUuid)) throw new Error("invalid_world_identity");
  const slug = displayName.normalize("NFKD").toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "world";
  const namespace = gameId.slice(0, 12);
  const suffix = worldUuid.replaceAll("-", "").slice(0, 8);
  const available = 32 - namespace.length - suffix.length - 2;
  const boundedSlug = slug.slice(0, Math.max(1, available)).replace(/-$/, "") || "w";
  return `${namespace}-${boundedSlug}-${suffix}`;
}

export function newWorldRecord(
  preset: PresetObservation,
  identity: Readonly<{ worldId: string; displayName: string; release: string }>,
  generationUuid: string,
  createdAt: string,
  access?: Readonly<{ placement?: WorldRecord["placement"]; connectivity: WorldRecord["connectivity"]; auth?: WorldRecord["auth"] }>,
): WorldRecord {
  const selectedAccess = access ?? { connectivity: "zerotier" };
  const placement = selectedAccess.placement ?? (selectedAccess.connectivity === "zerotier" ? "configured" : "fleet");
  if (
    !preset.releases.includes(identity.release) ||
    !ID.test(identity.worldId) || identity.displayName.length < 1 || identity.displayName.length > 80 ||
    !RELEASE.test(identity.release) || Number.isNaN(Date.parse(createdAt))
  ) throw new Error("invalid_world_creation");
  // A new world opens on the current revision only (ADR-0042).
  if (!usableByNewWipe(preset, identity.release)) throw new Error("release_outdated");
  const generationId = `gen-${generationUuid.replaceAll("-", "")}`;
  if (!GENERATION_ID.test(generationId)) throw new Error("invalid_generation_id");
  if (
    !["zerotier", "raw", "route53"].includes(selectedAccess.connectivity) ||
    (selectedAccess.auth !== undefined && selectedAccess.auth !== "game" && selectedAccess.auth !== "external") ||
    (selectedAccess.connectivity !== "zerotier" && selectedAccess.auth === undefined) ||
    // ZeroTier stays off disposable hosts (ADR-0033); the persistent host serves any connection (ADR-0085).
    (placement === "fleet" && selectedAccess.connectivity === "zerotier")
  ) throw new Error("invalid_world_connectivity");
  return {
    worldId: identity.worldId,
    gameId: preset.gameId,
    displayName: identity.displayName,
    status: "active",
    placement,
    connectivity: selectedAccess.connectivity,
    ...(selectedAccess.auth === undefined ? {} : { auth: selectedAccess.auth }),
    preset: { id: preset.id, source: preset.source, profileDigest: preset.profileDigest },
    currentGeneration: { id: generationId, release: identity.release, createdAt, source: { kind: "preset" } },
    previousGenerations: [],
  };
}

function generationId(generationUuid: string): string {
  const value = `gen-${generationUuid.replaceAll("-", "")}`;
  if (!GENERATION_ID.test(value)) throw new Error("invalid_generation_id");
  return value;
}

function closedCurrent(record: WorldRecord, closedAt: string): ClosedWorldGeneration {
  if (Number.isNaN(Date.parse(closedAt))) throw new Error("invalid_closed_at");
  return { ...record.currentGeneration, closedAt };
}

export function archiveWorldRecord(record: WorldRecord): WorldRecord {
  if (record.status === "archived") return record;
  return { ...record, status: "archived" };
}

export function withWorldAccess(
  record: WorldRecord,
  access: Readonly<{ placement: WorldRecord["placement"]; connectivity: WorldRecord["connectivity"]; auth?: WorldRecord["auth"]; warm?: boolean; onDemand?: boolean }>,
): WorldRecord {
  if (
    (access.placement !== "configured" && access.placement !== "fleet") ||
    (access.connectivity !== "zerotier" && access.connectivity !== "raw" && access.connectivity !== "route53") ||
    (access.auth !== undefined && access.auth !== "game" && access.auth !== "external") ||
    (access.connectivity !== "zerotier" && access.auth === undefined) ||
    (access.placement === "fleet" && access.connectivity === "zerotier")
  ) throw new Error("invalid_world_connectivity");
  if (access.warm === true && access.placement !== "fleet") throw new Error("invalid_world_warm");
  // Only a launched host can be kept for a world; leaving the fleet drops the choice.
  const warm = access.placement === "fleet" && (access.warm ?? record.warm === true);
  // The market matters only for a launched host; leaving the fleet drops the choice.
  const onDemand = access.placement === "fleet" && (access.onDemand ?? record.onDemand === true);
  const { auth: _previousAuth, warm: _previousWarm, onDemand: _previousOnDemand, ...rest } = record;
  return {
    ...rest, placement: access.placement, connectivity: access.connectivity,
    ...(access.auth === undefined ? {} : { auth: access.auth }),
    ...(warm ? { warm: true as const } : {}),
    ...(onDemand ? { onDemand: true as const } : {}),
  };
}

export function purgeGenerationIds(record: WorldRecord): readonly string[] {
  if (record.status !== "archived") throw new Error("world_not_archived");
  return [record.currentGeneration.id, ...record.previousGenerations.map((generation) => generation.id)];
}

export function regenerateWorldRecord(
  record: WorldRecord,
  preset: PresetObservation,
  release: string,
  generationUuid: string,
  createdAt: string,
): WorldRecord {
  if (record.status !== "active") throw new Error("world_archived");
  if (preset.gameId !== record.gameId || preset.id !== record.preset.id) throw new Error("preset_mismatch");
  if (preset.buildStatus !== "ready" || !preset.releases.includes(release) || !RELEASE.test(release) || Number.isNaN(Date.parse(createdAt))) {
    throw new Error("preset_release_not_ready");
  }
  // A wipe opens on the current revision only (ADR-0042).
  if (!usableByNewWipe(preset, release)) throw new Error("release_outdated");
  return {
    ...record,
    preset: {
      id: preset.id, source: preset.source, profileDigest: preset.profileDigest,
    },
    currentGeneration: { id: generationId(generationUuid), release, createdAt, source: { kind: "preset" } },
    previousGenerations: [...record.previousGenerations, closedCurrent(record, createdAt)],
  };
}

/**
 * Opens a new wipe from a backup. `release` is the release the backup ran
 * (backup-release.ts); without it the source wipe's origin release is used.
 */
export function restoreWorldRecord(
  record: WorldRecord,
  backup: Readonly<{ key: string; checksum: string; generationId: string; release?: string }>,
  generationUuid: string,
  createdAt: string,
): WorldRecord {
  if (
    !BACKUP_KEY.test(backup.key) || !backup.key.startsWith(`worlds/${record.worldId}/archives/`) ||
    !backup.key.endsWith(`-${backup.checksum}.tar.zst`) || !backup.key.includes(`-${backup.generationId}-`) ||
    !SHA256.test(backup.checksum) || !GENERATION_ID.test(backup.generationId) ||
    (backup.release !== undefined && !RELEASE.test(backup.release))
  ) {
    throw new Error("invalid_backup");
  }
  const source = [record.currentGeneration, ...record.previousGenerations]
    .find((generation) => generation.id === backup.generationId);
  if (source === undefined) throw new Error("backup_generation_unknown");
  return {
    ...record,
    status: "active",
    currentGeneration: {
      id: generationId(generationUuid), release: backup.release ?? source.release, createdAt,
      source: { kind: "backup", key: backup.key, checksum: backup.checksum, generationId: backup.generationId },
    },
    previousGenerations: [...record.previousGenerations, closedCurrent(record, createdAt)],
  };
}

function generationSource(value: unknown): GenerationSource | null {
  const source = object(value);
  if (source === null || source.kind === "preset") return { kind: "preset" };
  if (
    source.kind !== "backup" || typeof source.key !== "string" || !BACKUP_KEY.test(source.key) ||
    typeof source.checksum !== "string" || !SHA256.test(source.checksum) ||
    typeof source.generation_id !== "string" || !GENERATION_ID.test(source.generation_id)
  ) return null;
  return { kind: "backup", key: source.key, checksum: source.checksum, generationId: source.generation_id };
}

function parseGeneration(value: unknown, closed: boolean): WorldGeneration | ClosedWorldGeneration | null {
  const generation = object(value);
  const source = generationSource(generation?.source);
  if (
    generation === null || typeof generation.id !== "string" || !GENERATION_ID.test(generation.id) ||
    typeof generation.release !== "string" || !RELEASE.test(generation.release) ||
    typeof generation.created_at !== "string" || Number.isNaN(Date.parse(generation.created_at)) || source === null
  ) return null;
  const parsed = { id: generation.id, release: generation.release, createdAt: generation.created_at, source };
  if (!closed) return parsed;
  if (typeof generation.closed_at !== "string" || Number.isNaN(Date.parse(generation.closed_at))) return null;
  return { ...parsed, closedAt: generation.closed_at };
}

function generationDocument(generation: WorldGeneration | ClosedWorldGeneration): ObjectValue {
  return {
    id: generation.id,
    release: generation.release,
    created_at: generation.createdAt,
    ...(generation.source.kind === "preset" ? { source: { kind: "preset" } } : { source: {
      kind: "backup", key: generation.source.key, checksum: generation.source.checksum,
      generation_id: generation.source.generationId,
    } }),
    ...("closedAt" in generation ? { closed_at: generation.closedAt } : {}),
  };
}

export function worldRecordDocument(record: WorldRecord): ObjectValue {
  return {
    schema_version: 1,
    world_id: record.worldId,
    game: record.gameId,
    display_name: record.displayName,
    status: record.status,
    placement: record.placement,
    connectivity: record.connectivity,
    ...(record.auth === undefined ? {} : { auth: record.auth }),
    ...(record.warm ? { warm: true } : {}),
    ...(record.onDemand ? { on_demand: true } : {}),
    storage_layout: "generation",
    // Stored names (AGENTS.md): a GitHub preset keeps `repository` and `commit`;
    // a console preset is `origin: "panel"` and its `revision` (ADR-0116).
    preset: {
      id: record.preset.id,
      ...(record.preset.source.kind === "github-snapshot"
        ? { repository: record.preset.source.repository, commit: record.preset.source.commit }
        : { origin: "panel", revision: record.preset.source.revision }),
      profile_digest: record.preset.profileDigest,
    },
    current_generation: generationDocument(record.currentGeneration),
    previous_generations: record.previousGenerations.map(generationDocument),
    ...(record.gameSettings === undefined ? {} : { game_settings: {
      values: record.gameSettings.values,
      updated_at: record.gameSettings.updatedAt,
      updated_by: { identity_id: record.gameSettings.updatedBy.identityId, display_name: record.gameSettings.updatedBy.displayName },
    } }),
    ...(record.whitelist === undefined ? {} : { whitelist: {
      names: record.whitelist.names,
      updated_at: record.whitelist.updatedAt,
      updated_by: { identity_id: record.whitelist.updatedBy.identityId, display_name: record.whitelist.updatedBy.displayName },
    } }),
    ...(record.configFiles === undefined ? {} : { config_files: Object.fromEntries(Object.entries(record.configFiles).map(([path, file]) => [path, {
      sha256: file.sha256, bytes: file.bytes, base_sha256: file.baseSha256, updated_at: file.updatedAt,
      updated_by: { identity_id: file.updatedBy.identityId, display_name: file.updatedBy.displayName },
    }])) }),
  };
}

// --- Translations (ADR-0097) -----------------------------------------------------
// A record keeps the shape of the day it was written; nothing rewrites it in
// place. Each translation lifts one older shape by one step, in order, so the
// rest of the code reads one shape. A writer always writes the newest shape.
// A new field with a meaning for old records gets a translation here, never a
// default at the place that reads it.
type Translation = Readonly<{ name: string; applies: (root: ObjectValue) => boolean; apply: (root: ObjectValue) => ObjectValue }>;

export const WORLD_RECORD_TRANSLATIONS: readonly Translation[] = [
  {
    // Before ADR-0085 the connection decided the host: ZeroTier on the
    // configured host, anything else on the fleet.
    name: "placement-from-connectivity",
    applies: (root) => root.placement === undefined,
    apply: (root) => ({ ...root, placement: root.connectivity === "zerotier" ? "configured" : "fleet" }),
  },
];

/** The stored document lifted to the newest shape; the names of the translations it needed. */
export function translateWorldDocument(root: ObjectValue): Readonly<{ document: ObjectValue; applied: readonly string[] }> {
  let document = root;
  const applied: string[] = [];
  for (const translation of WORLD_RECORD_TRANSLATIONS) {
    if (!translation.applies(document)) continue;
    document = translation.apply(document);
    applied.push(translation.name);
  }
  return { document, applied };
}

function parseRecordPreset(value: unknown): WorldRecord["preset"] | null {
  const preset = object(value);
  if (
    preset === null || typeof preset.id !== "string" || !ID.test(preset.id) ||
    typeof preset.profile_digest !== "string" || !SHA256.test(preset.profile_digest)
  ) return null;
  const source = recordPresetSource(preset);
  return source === null ? null : { id: preset.id, source, profileDigest: preset.profile_digest };
}

function recordPresetSource(preset: Readonly<Record<string, unknown>>): PresetSource | null {
  if (preset.origin === "panel") {
    if (preset.repository !== undefined || preset.commit !== undefined) return null;
    return typeof preset.revision === "string" && SHA256.test(preset.revision) ? { kind: "panel", revision: preset.revision } : null;
  }
  if (preset.origin !== undefined || preset.revision !== undefined) return null;
  if (typeof preset.repository !== "string" || !preset.repository.startsWith("https://github.com/")) return null;
  if (typeof preset.commit !== "string" || !COMMIT.test(preset.commit)) return null;
  return { kind: "github-snapshot", repository: preset.repository, commit: preset.commit };
}

type BackupSource = Extract<WorldGeneration["source"], { kind: "backup" }>;

// A restore source is one of this world's own archives, named for the closed generation it came from.
function backupSourceBelongs(worldId: string, source: BackupSource, history: readonly ClosedWorldGeneration[]): boolean {
  return source.key.startsWith(`worlds/${worldId}/archives/`) &&
    source.key.endsWith(`-${source.checksum}.tar.zst`) &&
    source.key.includes(`-${source.generationId}-`) &&
    history.some((item) => item.id === source.generationId);
}

type WorldRoot = ObjectValue & Readonly<{
  world_id: string;
  game: string;
  display_name: string;
  status: "active" | "archived";
  connectivity: "zerotier" | "raw" | "route53";
  auth?: "game" | "external";
  placement: "configured" | "fleet";
}>;

// The fields every stored world carries, whatever its generations and settings.
function isWorldRoot(root: ObjectValue | null | undefined): root is WorldRoot {
  return root !== null && root !== undefined &&
    root.schema_version === 1 && root.storage_layout === "generation" &&
    typeof root.world_id === "string" && ID.test(root.world_id) &&
    typeof root.game === "string" && ID.test(root.game) &&
    typeof root.display_name === "string" && root.display_name.length >= 1 && root.display_name.length <= 80 &&
    (root.status === "active" || root.status === "archived") &&
    (root.connectivity === "zerotier" || root.connectivity === "raw" || root.connectivity === "route53") &&
    (root.auth === undefined || root.auth === "game" || root.auth === "external") &&
    (root.connectivity === "zerotier" || root.auth !== undefined) &&
    (root.placement === "configured" || root.placement === "fleet") &&
    (root.warm === undefined || typeof root.warm === "boolean") &&
    (root.on_demand === undefined || typeof root.on_demand === "boolean") &&
    // ZeroTier never runs on a fleet host (ADR-0033); the configured host serves any connection (ADR-0085).
    !(root.placement === "fleet" && root.connectivity === "zerotier");
}

export function parseWorldRecord(value: unknown): WorldRecord | null {
  const stored = object(value);
  const root = stored === null ? null : translateWorldDocument(stored).document;
  const preset = parseRecordPreset(root?.preset);
  const generation = parseGeneration(root?.current_generation, false);
  const previousValues = root?.previous_generations ?? [];
  const previous = Array.isArray(previousValues) ? previousValues.map((value) => parseGeneration(value, true)) : null;
  const gameSettings = root?.game_settings === undefined ? undefined : parseGameSettings(root.game_settings);
  const whitelist = root?.whitelist === undefined ? undefined : parseWhitelist(root.whitelist, root.game);
  const configFiles = root?.config_files === undefined ? undefined : parseConfigFiles(root.config_files, root.game);
  if (
    !isWorldRoot(root) ||
    preset === null ||
    generation === null || previous === null || previous.includes(null) ||
    gameSettings === null || whitelist === null || configFiles === null
  ) return null;
  const current = generation as WorldGeneration;
  const history = previous as ClosedWorldGeneration[];
  const ids = [current.id, ...history.map((item) => item.id)];
  const backupSource = current.source.kind === "backup" ? current.source : null;
  if (
    new Set(ids).size !== ids.length ||
    history.some((item) => Date.parse(item.closedAt) < Date.parse(item.createdAt)) ||
    (backupSource !== null && !backupSourceBelongs(root.world_id, backupSource, history))
  ) return null;
  return {
    worldId: root.world_id,
    gameId: root.game,
    displayName: root.display_name,
    status: root.status,
    placement: root.placement,
    connectivity: root.connectivity,
    ...(root.auth === undefined ? {} : { auth: root.auth }),
    ...(root.warm === true ? { warm: true as const } : {}),
    ...(root.on_demand === true ? { onDemand: true as const } : {}),
    preset,
    currentGeneration: current,
    previousGenerations: history,
    ...(gameSettings === undefined ? {} : { gameSettings }),
    ...(whitelist === undefined ? {} : { whitelist }),
    ...(configFiles === undefined ? {} : { configFiles }),
  };
}
