import { ListObjectsV2Command, type S3Client } from "@aws-sdk/client-s3";

import { parsePresetCatalog } from "./preset-catalog.ts";
import { presetReleasesPrefix } from "./release-artifacts.ts";
import { s3CatalogStore } from "./s3-release-retirement.ts";
import type { ReleaseStateReader } from "./release-usable.ts";
import type { OfferRetirement, RemovedPresetPorts } from "./retirement-offers.ts";

type S3Send = Pick<S3Client, "send">;

const RELEASE_FOLDER = /\/(\d+\.\d+)\/$/;

/** The catalog and the release folders of the release bucket, for the offers after a purge (ADR-0119). */
export function s3RemovedPresetPorts(s3: S3Send, bucket: string, releaseState: ReleaseStateReader, offer: OfferRetirement): RemovedPresetPorts {
  return {
    async presetListed(gameId, presetId) {
      const catalog = await s3CatalogStore(s3, bucket).read(gameId);
      if (catalog === null) return false;
      const presets = parsePresetCatalog(catalog.document, gameId);
      if (presets === null) throw new Error("invalid_preset_catalog");
      return presets.some((preset) => preset.id === presetId);
    },
    async releasesOf(gameId, presetId) {
      const releases: string[] = [];
      let token: string | undefined;
      do {
        const page = await s3.send(new ListObjectsV2Command({ // NOSONAR paginated: the next token comes from the previous page
          Bucket: bucket, Prefix: presetReleasesPrefix(gameId, presetId), Delimiter: "/", ...(token ? { ContinuationToken: token } : {}),
        }));
        for (const prefix of page.CommonPrefixes ?? []) {
          const release = prefix.Prefix?.match(RELEASE_FOLDER)?.[1];
          if (release !== undefined) releases.push(release);
        }
        token = page.NextContinuationToken;
      } while (token);
      return releases;
    },
    releaseState: (gameId, presetId, release) => releaseState(gameId, presetId, release),
    offer,
  };
}
