import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";
import { panelPublishInput, type PanelPreset } from "./panel-presets.ts";
import { parsePresetCatalog } from "./preset-catalog.ts";
import { panelPresetClaimKey } from "./preset-sources.ts";

/** What making a console preset needs (ADR-0116 section 4). */
export type PanelPresetPorts = Readonly<{
  /** The ids a game's catalog holds, of any source; empty without a catalog. */
  presetIds(gameId: string): Promise<readonly string[]>;
  /** Holds the id for this revision; false when another revision holds it. A retry of the same one holds it again. */
  claim(preset: PanelPreset): Promise<boolean>;
  /** Writes the file once. Its key names its digest, so a file already there is this one. */
  write(preset: PanelPreset): Promise<void>;
  /** Asks the catalog builder to publish the preset. */
  publish(preset: PanelPreset): Promise<void>;
}>;

const missing = (error: unknown) => error instanceof Error && ["NoSuchKey", "NotFound"].includes(error.name);
const present = (error: unknown) => error instanceof Error && ["PreconditionFailed", "ConditionalRequestConflict"].includes(error.name);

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
      const held = await s3.send(new GetObjectCommand({ Bucket: env().bucket, Key }));
      const value = JSON.parse(await held.Body!.transformToString()) as { digest?: unknown };
      return value.digest === preset.digest;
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

/** The adapter as deployed, its clients made here. */
export function awsPanelPresets(): PanelPresetPorts {
  return s3PanelPresets(new S3Client({}), new SFNClient({}), () => {
    const bucket = process.env.RELEASE_BUCKET;
    const machine = process.env.PUBLISH_PRESET_CATALOG_STATE_MACHINE_ARN;
    if (!bucket || !machine) throw new Error("preset_publish_unavailable");
    return { bucket, machine };
  });
}
