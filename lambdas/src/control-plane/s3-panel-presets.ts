import { LambdaClient } from "@aws-sdk/client-lambda";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { requestRetirement } from "./aws-release-retirement.ts";
import { panelPublishInput, type PanelPreset } from "./panel-presets.ts";
import { parsePresetCatalog } from "./preset-catalog.ts";
import type { PresetDeletionPorts } from "./preset-deletion.ts";
import { panelPresetClaimKey, panelPresetKey } from "./preset-sources.ts";
import { s3CatalogStore } from "./s3-release-retirement.ts";

/** What making a console preset needs (ADR-0116 section 4). */
export type PanelPresetPorts = Readonly<{
  /** The ids a game's catalog holds, of any source; empty without a catalog. */
  presetIds(gameId: string): Promise<readonly string[]>;
  /** Holds the id for this revision; false when another revision or a deleted preset holds it. A retry of the same one holds it again. */
  claim(preset: PanelPreset): Promise<boolean>;
  /** Writes the file once. Its key names its digest, so a file already there is this one. */
  write(preset: PanelPreset): Promise<void>;
  /** Asks the catalog builder to publish the preset. */
  publish(preset: PanelPreset): Promise<void>;
  /** The file of a console preset's current revision, as the catalog names it; null for another preset. */
  revision?(gameId: string, presetId: string): Promise<unknown>;
}>;

const missing = (error: unknown) => error instanceof Error && ["NoSuchKey", "NotFound"].includes(error.name);
const present = (error: unknown) => error instanceof Error && ["PreconditionFailed", "ConditionalRequestConflict"].includes(error.name);

type Claim = Readonly<{ digest?: unknown; deleted?: unknown }>;

async function readClaim(s3: S3Client, bucket: string, gameId: string, presetId: string): Promise<Claim | null> {
  try {
    const held = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: panelPresetClaimKey(gameId, presetId) }));
    return JSON.parse(await held.Body!.transformToString()) as Claim;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

export function s3PanelPresets(s3: S3Client, sfn: SFNClient, env: () => Readonly<{ bucket: string; machine: string }>): PanelPresetPorts {
  return {
    async presetIds(gameId) {
      try {
        const result = await s3.send(new GetObjectCommand({ Bucket: env().bucket, Key: `presets/${gameId}/catalog.json` }));
        const presets = parsePresetCatalog(JSON.parse(await result.Body!.transformToString()), gameId);
        if (presets === null) throw new Error("invalid_preset_catalog");
        return presets.map((preset) => preset.id);
      } catch (error) {
        if (missing(error)) return [];
        throw error;
      }
    },
    async claim(preset) {
      const Key = panelPresetClaimKey(preset.gameId, preset.id);
      try {
        await s3.send(new PutObjectCommand({
          Bucket: env().bucket, Key, Body: JSON.stringify({ digest: preset.digest }), ContentType: "application/json",
          ServerSideEncryption: "AES256", IfNoneMatch: "*",
        }));
        return true;
      } catch (error) {
        if (!present(error)) throw error;
      }
      const value = await readClaim(s3, env().bucket, preset.gameId, preset.id);
      return value !== null && value.deleted !== true && value.digest === preset.digest;
    },
    async write(preset) {
      try {
        await s3.send(new PutObjectCommand({
          Bucket: env().bucket, Key: preset.key, Body: preset.bytes, ContentType: "application/json",
          ServerSideEncryption: "AES256", IfNoneMatch: "*",
        }));
      } catch (error) {
        if (!present(error)) throw error;
      }
    },
    async revision(gameId, presetId) {
      let catalog: unknown;
      try {
        const result = await s3.send(new GetObjectCommand({ Bucket: env().bucket, Key: `presets/${gameId}/catalog.json` }));
        catalog = JSON.parse(await result.Body!.transformToString());
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
      const preset = parsePresetCatalog(catalog, gameId)?.find((candidate) => candidate.id === presetId);
      if (preset?.source.kind !== "panel") return null;
      const file = await s3.send(new GetObjectCommand({ Bucket: env().bucket, Key: panelPresetKey(gameId, presetId, preset.source.revision) }));
      return JSON.parse(await file.Body!.transformToString());
    },
    async publish(preset) {
      // One execution per revision: a retried request starts none twice.
      const name = `panel-${preset.gameId}-${preset.id}-${preset.digest.slice(0, 16)}`.slice(0, 80);
      try {
        await sfn.send(new StartExecutionCommand({ stateMachineArn: env().machine, name, input: JSON.stringify(panelPublishInput(preset)) }));
      } catch (error) {
        if (!(error instanceof Error && error.name === "ExecutionAlreadyExists")) throw error;
      }
    },
  };
}

/** Deleting a console preset (ADR-0119): the catalog under its ETag, the id's claim kept and marked deleted, and retirement offers. */
export function s3PresetDeletion(s3: S3Client, offer: PresetDeletionPorts["offer"], bucket: () => string): PresetDeletionPorts {
  return {
    catalogs: {
      read: (gameId) => s3CatalogStore(s3, bucket()).read(gameId),
      write: (gameId, document, etag) => s3CatalogStore(s3, bucket()).write(gameId, document, etag),
    },
    async retireClaim(gameId, presetId) {
      const claim = await readClaim(s3, bucket(), gameId, presetId);
      if (claim?.deleted === true) return;
      await s3.send(new PutObjectCommand({
        Bucket: bucket(), Key: panelPresetClaimKey(gameId, presetId), Body: JSON.stringify({ ...claim, deleted: true }),
        ContentType: "application/json", ServerSideEncryption: "AES256",
      }));
    },
    async claimRetired(gameId, presetId) {
      return (await readClaim(s3, bucket(), gameId, presetId))?.deleted === true;
    },
    offer,
  };
}

/** The adapter as deployed, its clients made here. */
export function awsPanelPresets(): PanelPresetPorts {
  return s3PanelPresets(new S3Client({}), new SFNClient({}), () => {
    const bucket = process.env.RELEASE_BUCKET;
    const machine = process.env.PUBLISH_PRESET_CATALOG_STATE_MACHINE_ARN;
    if (!bucket || !machine) throw new Error("preset_publish_unavailable");
    return { bucket, machine };
  });
}

/** Preset deletion as deployed. */
export function awsPresetDeletion(): PresetDeletionPorts {
  const lambda = new LambdaClient({});
  return s3PresetDeletion(new S3Client({}), (request) => requestRetirement(lambda, request), () => {
    const bucket = process.env.RELEASE_BUCKET;
    if (!bucket) throw new Error("preset_delete_unavailable");
    return bucket;
  });
}
