import { GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import type { DiagnosticsLinks } from "./host-control.ts";
import { attachmentDisposition } from "./release-artifacts.ts";

/** A host's diagnostics archives in the backup bucket (ADR-0126). */
export function s3DiagnosticsLinks(s3: S3Client, bucket: () => string): DiagnosticsLinks {
  return {
    link: async (key, expiresIn) => {
      if (!key.startsWith("diagnostics/")) throw new Error(`not a diagnostics key: ${key}`);
      try {
        await s3.send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
      } catch (error) {
        if ((error as { name?: string }).name === "NotFound") return null;
        throw error;
      }
      return getSignedUrl(s3, new GetObjectCommand({
        Bucket: bucket(), Key: key, ResponseContentDisposition: attachmentDisposition(key.slice(key.lastIndexOf("/") + 1)),
      }), { expiresIn });
    },
  };
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable: ${name}`);
  return value;
}

export const awsDiagnosticsLinks: DiagnosticsLinks = s3DiagnosticsLinks(new S3Client({}), () => requiredEnv("BACKUP_BUCKET"));
