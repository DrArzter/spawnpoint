import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import { resolveBackupRelease } from "../control-plane/backup-release.ts";
import { backupInventory } from "../control-plane/backups.ts";
import { dynamoReleaseStateReader } from "../control-plane/dynamo-release-state.ts";
import { parsePresetCatalog, usableByNewWipe } from "../control-plane/preset-catalog.ts";
import { ReleaseHolders, resolveFromWorldRecords } from "../control-plane/release-holders.ts";
import { ReleaseRefs } from "../control-plane/dynamo-release-refs.ts";
import { requireReleaseUsable } from "../control-plane/release-usable.ts";
import { type ReleaseState } from "../control-plane/release-state.ts";
import { releaseManifestKey } from "../control-plane/release-artifacts.ts";
import { restoreWithPublishedRelease } from "../control-plane/restore-guard.ts";
import { requestRetirement } from "../control-plane/aws-release-retirement.ts";
import { offerReleasesOfRemovedPreset } from "../control-plane/retirement-offers.ts";
import { s3RemovedPresetPorts } from "../control-plane/s3-removed-preset.ts";
import { s3BackupReleaseSources } from "../control-plane/s3-backup-release.ts";
import { S3ReleaseStateStore } from "../control-plane/s3-release-state-store.ts";
import { s3WorldObjects, type StoredJson } from "../control-plane/s3-world-objects.ts";
import { S3WorldReader, S3WorldRepository } from "../control-plane/s3-world-repository.ts";
import {
  archiveWorldRecord, parseWorldRecord, purgeGenerationIds, regenerateWorldRecord, type WorldRecord,
} from "../control-plane/world-registry.ts";

type Input = Readonly<{
  action: "archive" | "regenerate" | "restore" | "purge";
  worldId: string;
  generationUuid?: string;
  targetGenerationId?: string;
  backupKey?: string;
  release?: string;
  requestedAt: string;
  requestedBy: string;
}>;

const WORLD_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GENERATION_ID = /^gen-[0-9a-f]{32}$/;
const s3 = new S3Client({});
const objects = s3WorldObjects(s3);
const table = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const readReleaseState = dynamoReleaseStateReader(table);
const lambda = new LambdaClient({});

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable: ${name}`);
  return value;
}

// Holder first (ADR-0080): both stores add the generation's holder before they write.
function releaseHolders(bucket: string): ReleaseHolders {
  return new ReleaseHolders(new ReleaseRefs(table), resolveFromWorldRecords(new S3WorldReader(s3, bucket)));
}



function parseInput(value: unknown): Input {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_input");
  const input = value as Record<string, unknown>;
  if (
    (input.action !== "archive" && input.action !== "regenerate" && input.action !== "restore" && input.action !== "purge") ||
    typeof input.worldId !== "string" || !WORLD_ID.test(input.worldId) ||
    typeof input.requestedAt !== "string" || Number.isNaN(Date.parse(input.requestedAt)) ||
    typeof input.requestedBy !== "string" || !input.requestedBy ||
    (input.action !== "archive" && input.action !== "purge" && (typeof input.generationUuid !== "string" || !UUID.test(input.generationUuid))) ||
    (input.action === "purge" && (typeof input.targetGenerationId !== "string" || !GENERATION_ID.test(input.targetGenerationId))) ||
    (input.action === "restore" && typeof input.backupKey !== "string") ||
    (input.action === "regenerate" && (typeof input.release !== "string" || !/^\d+\.\d+$/.test(input.release)))
  ) throw new Error("invalid_input");
  return input as Input;
}



function purgeMarker(value: Record<string, unknown>, worldId: string, targetGenerationId: string) {
  const generations = value.generation_ids;
  if (
    value.schema_version !== 1 || value.world_id !== worldId || value.target_generation_id !== targetGenerationId ||
    (value.status !== "pending" && value.status !== "completed") || !Array.isArray(generations) ||
    generations.length < 1 || generations.some((generation) => typeof generation !== "string" || !GENERATION_ID.test(generation))
  ) throw new Error("invalid_purge_marker");
  // A marker written before ADR-0119 names no preset; its purge offers nothing.
  const preset = typeof value.game_id === "string" && typeof value.preset_id === "string"
    ? { gameId: value.game_id, presetId: value.preset_id } : null;
  return { status: value.status, generations: generations as string[], preset };
}

type PurgeMarker = Readonly<{
  stored: StoredJson; generations: readonly string[]; completed: boolean;
  preset: Readonly<{ gameId: string; presetId: string }> | null;
}>;

// The world's record now names another generation: the purge either finished
// earlier or the operation id belongs to something else.
function supersededPurge(input: Input, targetGenerationId: string, marker: StoredJson | null) {
  if (marker !== null && purgeMarker(marker.value, input.worldId, targetGenerationId).status === "completed") {
    return { result: "already_applied", worldId: input.worldId, generationId: targetGenerationId };
  }
  throw new Error("operation_id_conflict");
}

// Reads the purge marker, or writes the pending one that fixes which generations go.
async function openPurgeMarker(
  input: Input, releaseBucket: string, markerKey: string, existing: StoredJson | null, record: WorldRecord | null,
): Promise<PurgeMarker> {
  const targetGenerationId = input.targetGenerationId!;
  if (existing !== null) {
    const parsed = purgeMarker(existing.value, input.worldId, targetGenerationId);
    return { stored: existing, generations: parsed.generations, completed: parsed.status === "completed", preset: parsed.preset };
  }
  if (record?.worldId !== input.worldId) throw new Error("invalid_world_record");
  const generations = purgeGenerationIds(record);
  const document = {
    schema_version: 1, world_id: input.worldId, target_generation_id: targetGenerationId,
    status: "pending", generation_ids: generations, requested_at: input.requestedAt, requested_by: input.requestedBy,
    game_id: record.gameId, preset_id: record.preset.id,
  };
  await objects.createJson(releaseBucket, markerKey, document);
  return {
    stored: await objects.readJson(releaseBucket, markerKey), generations, completed: false,
    preset: { gameId: record.gameId, presetId: record.preset.id },
  };
}

async function purgeWorld(input: Input, releaseBucket: string) {
  const targetGenerationId = input.targetGenerationId!;
  const markerKey = `worlds/${input.worldId}/purges/${targetGenerationId}.json`;
  const recordKey = `worlds/${input.worldId}/world.json`;
  const existingMarker = await objects.readJsonIfAny(releaseBucket, markerKey);
  const storedRecord = await objects.readJsonIfAny(releaseBucket, recordKey);
  const currentRecord = storedRecord === null ? null : parseWorldRecord(storedRecord.value);
  if (storedRecord !== null && currentRecord === null) throw new Error("invalid_world_record");
  if (currentRecord !== null && currentRecord.currentGeneration.id !== targetGenerationId) {
    return supersededPurge(input, targetGenerationId, existingMarker);
  }
  const marker = await openPurgeMarker(input, releaseBucket, markerKey, existingMarker, currentRecord);
  if (marker.completed) {
    if (storedRecord !== null) await objects.purge(releaseBucket, recordKey, recordKey);
    await offerRemovedPresetReleases(marker, input, releaseBucket);
    return { result: storedRecord === null ? "already_applied" : "purge", worldId: input.worldId, generationId: targetGenerationId };
  }

  const backupBucket = requiredEnv("BACKUP_BUCKET");
  await objects.purge(backupBucket, `worlds/${input.worldId}/archives/`);
  await objects.purge(releaseBucket, `worlds/${input.worldId}/generations/`);
  await objects.purge(releaseBucket, `worlds/${input.worldId}/release.json`, `worlds/${input.worldId}/release.json`);
  await objects.replaceJson(releaseBucket, markerKey, marker.stored.etag, { ...marker.stored.value, status: "completed", purged_at: input.requestedAt });
  await objects.purge(releaseBucket, recordKey, recordKey);
  await offerRemovedPresetReleases(marker, input, releaseBucket);
  return { result: "purge", worldId: input.worldId, generationId: targetGenerationId, generations: marker.generations };
}

// After the record is gone, so retirement's live check no longer sees this world (ADR-0119, decision 5). The purge
// is done whatever happens here: a failed offer leaves its releases held, and the reconciler reports them.
async function offerRemovedPresetReleases(marker: PurgeMarker, input: Input, releaseBucket: string): Promise<void> {
  if (marker.preset === null) return;
  const { gameId, presetId } = marker.preset;
  try {
    const ports = s3RemovedPresetPorts(s3, releaseBucket, readReleaseState, (request) => requestRetirement(lambda, request));
    const result = await offerReleasesOfRemovedPreset(ports, gameId, presetId, input.requestedBy);
    console.info(JSON.stringify({ event: "purge_retirement_offers", worldId: input.worldId, gameId, presetId, ...result }));
  } catch (error) {
    console.error("purge_retirement_offers_failed", { worldId: input.worldId, gameId, presetId, errorName: error instanceof Error ? error.name : "UnknownError" });
  }
}

async function verifiedBackups(worldId: string) {
  return backupInventory(await objects.list(requiredEnv("BACKUP_BUCKET"), `worlds/${worldId}/archives/`, 1000), 1000).entries;
}

async function latestPreset(record: WorldRecord) {
  const releaseBucket = requiredEnv("RELEASE_BUCKET");
  const { value } = await objects.readJson(releaseBucket, `presets/${record.gameId}/catalog.json`);
  const presets = parsePresetCatalog(value, record.gameId);
  if (presets === null) throw new Error("invalid_preset_catalog");
  const preset = presets.find((candidate) => candidate.id === record.preset.id);
  if (preset === undefined) throw new Error("preset_removed");
  return preset;
}

async function publishedReleaseExists(gameId: string, presetId: string, release: string): Promise<boolean> {
  return objects.exists(requiredEnv("RELEASE_BUCKET"), releaseManifestKey(gameId, presetId, release));
}

async function writeInitialReleaseState(record: WorldRecord, input: Input): Promise<void> {
  const bucket = requiredEnv("RELEASE_BUCKET");
  const store = new S3ReleaseStateStore(s3, bucket, releaseHolders(bucket));
  const state: ReleaseState = {
    worldId: record.worldId,
    generationId: record.currentGeneration.id,
    desiredRelease: record.currentGeneration.release,
    activeRelease: null,
    updatedAt: input.requestedAt,
    updatedBy: input.requestedBy,
    source: input.action === "restore" ? "restore-backup" : "start-wipe",
  };
  try {
    await store.create(state, { gameId: record.gameId, presetId: record.preset.id });
  } catch (error) {
    if (!(error instanceof Error) || (error.name !== "PreconditionFailed" && error.name !== "ConditionalRequestConflict")) throw error;
    const existing = await store.read({ worldId: state.worldId, generationId: state.generationId });
    if (existing?.state.desiredRelease !== state.desiredRelease) throw new Error("release_state_conflict");
  }
}

// Did an earlier attempt of this operation already apply it?
function appliedEarlier(input: Input, record: WorldRecord, expectedGenerationId: string | null): boolean {
  if (input.action === "archive") return record.status === "archived";
  if (record.currentGeneration.id !== expectedGenerationId) return false;
  if (input.action === "restore" && (record.currentGeneration.source.kind !== "backup" || record.currentGeneration.source.key !== input.backupKey)) {
    throw new Error("operation_id_conflict");
  }
  return true;
}

type Backups = Awaited<ReturnType<typeof verifiedBackups>>;

async function nextRecord(input: Input, record: WorldRecord, backups: Backups): Promise<WorldRecord> {
  if (input.action === "archive") return archiveWorldRecord(record);
  if (input.action === "regenerate") {
    const release = input.release!;
    const preset = await latestPreset(record);
    if (!preset.releases.includes(release)) throw new Error("release_not_available");
    if (!usableByNewWipe(preset, release)) throw new Error("release_outdated");
    await requireReleaseUsable(readReleaseState, record.gameId, record.preset.id, release);
    return regenerateWorldRecord(record, preset, release, input.generationUuid!, input.requestedAt);
  }
  const backup = backups.find((candidate) => candidate.key === input.backupKey);
  if (backup === undefined || backup.generationId === null) throw new Error("backup_not_verified");
  // The backup is restored onto the release it ran (ADR-0052), not its wipe's origin.
  const ran = await resolveBackupRelease(record, backup.key,
    s3BackupReleaseSources(s3, requiredEnv("BACKUP_BUCKET"), requiredEnv("RELEASE_BUCKET")));
  if (typeof ran === "string") throw new Error(ran === "unknown_backup" ? "backup_not_verified" : "backup_generation_unknown");
  return restoreWithPublishedRelease(record, {
    key: backup.key, checksum: backup.checksum, generationId: backup.generationId, release: ran.release,
  }, input.generationUuid!, input.requestedAt, publishedReleaseExists, readReleaseState);
}

// A generation that ran a release must have a verified backup before it is replaced.
async function requireCurrentGenerationBackup(record: WorldRecord, backups: Backups, releaseStates: S3ReleaseStateStore): Promise<void> {
  const currentRelease = await releaseStates.readOrMigrateLegacy({ worldId: record.worldId, generationId: record.currentGeneration.id });
  const ran = (currentRelease?.state.activeRelease ?? null) !== null;
  if (ran && !backups.some((backup) => backup.generationId === record.currentGeneration.id)) {
    throw new Error("current_generation_backup_missing");
  }
}

export async function handler(event: unknown) {
  const input = parseInput(event);
  const releaseBucket = requiredEnv("RELEASE_BUCKET");
  if (input.action === "purge") return purgeWorld(input, releaseBucket);
  const holders = releaseHolders(releaseBucket);
  const worlds = new S3WorldRepository(s3, releaseBucket, holders);
  const stored = await worlds.read(input.worldId);
  if (stored === null) throw new Error("invalid_world_record");
  const record = stored.record;

  const expectedGenerationId = input.generationUuid ? `gen-${input.generationUuid.replaceAll("-", "")}` : null;
  let next = record;
  const changed = !appliedEarlier(input, record, expectedGenerationId);
  if (changed) {
    const backups = await verifiedBackups(record.worldId);
    await requireCurrentGenerationBackup(record, backups, new S3ReleaseStateStore(s3, releaseBucket, holders));
    next = await nextRecord(input, record, backups);
    await worlds.replace(next, stored.etag);
  }
  if (input.action !== "archive") await writeInitialReleaseState(next, input);
  return { result: changed ? input.action : "already_applied", worldId: next.worldId, generationId: next.currentGeneration.id };
}
