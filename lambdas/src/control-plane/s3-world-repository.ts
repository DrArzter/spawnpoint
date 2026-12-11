import {
  GetObjectCommand, ListObjectsV2Command, NoSuchKey, PutObjectCommand, S3Client,
} from "@aws-sdk/client-s3";

import type { ReleaseHolders } from "./release-holders.ts";
import { parseWorldRecord, worldRecordDocument, type WorldRecord } from "./world-registry.ts";

export type StoredWorld = Readonly<{ record: WorldRecord; etag: string }>;

const WORLD_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

function key(worldId: string): string {
  if (!WORLD_ID.test(worldId)) throw new Error("invalid_world_id");
  return `worlds/${worldId}/world.json`;
}

function missing(error: unknown): boolean {
  return error instanceof NoSuchKey || (error instanceof Error && (error.name === "NoSuchKey" || error.name === "NotFound"));
}

/** Reads world records and has no write method: the type a read-only call site holds (ADR-0080). */
export class S3WorldReader {
  protected readonly s3: S3Client;
  protected readonly bucket: string;

  constructor(s3: S3Client, bucket: string) {
    this.s3 = s3;
    this.bucket = bucket;
  }

  async read(worldId: string): Promise<StoredWorld | null> {
    try {
      const response = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key(worldId) }));
      const body = await response.Body?.transformToString();
      if (!body || !response.ETag) throw new Error("invalid_world_record");
      const record = parseWorldRecord(JSON.parse(body) as unknown);
      if (record?.worldId !== worldId) throw new Error("invalid_world_record");
      return { record, etag: response.ETag };
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async list(): Promise<readonly WorldRecord[]> {
    // Every page: a world past the first page of keys is still a world.
    const ids: string[] = [];
    let ContinuationToken: string | undefined;
    do {
      // Sequential: each page's token comes from the page before.
      const listing = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: "worlds/", ContinuationToken }));
      for (const object of listing.Contents ?? []) {
        const match = object.Key?.match(/^worlds\/([a-z0-9][a-z0-9-]{0,31})\/world\.json$/);
        if (match?.[1]) ids.push(match[1]);
      }
      ContinuationToken = listing.IsTruncated ? listing.NextContinuationToken : undefined;
    } while (ContinuationToken);
    const records = await Promise.all(ids.map(async (worldId) => {
      try {
        return (await this.read(worldId))?.record ?? null;
      } catch (error) {
        console.error("world_record_read_failed", { worldId, errorName: error instanceof Error ? error.name : "UnknownError" });
        return null;
      }
    }));
    return records.filter((record): record is WorldRecord => record !== null);
  }
}

/** Every write holds the current generation's release first, so a call site cannot forget it: the holders argument is required. */
export class S3WorldRepository extends S3WorldReader {
  private readonly holders: ReleaseHolders;

  constructor(s3: S3Client, bucket: string, holders: ReleaseHolders) {
    super(s3, bucket);
    this.holders = holders;
  }

  async create(record: WorldRecord): Promise<void> {
    await this.holders.holdRecord(record);
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key(record.worldId), Body: JSON.stringify(worldRecordDocument(record)),
      ContentType: "application/json", ServerSideEncryption: "AES256", IfNoneMatch: "*",
    }));
  }

  async replace(record: WorldRecord, etag: string): Promise<void> {
    if (!etag) throw new Error("missing_world_record_etag");
    await this.holders.holdRecord(record);
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key(record.worldId), Body: JSON.stringify(worldRecordDocument(record)),
      ContentType: "application/json", ServerSideEncryption: "AES256", IfMatch: etag,
    }));
  }
}
