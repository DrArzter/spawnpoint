import {
  CreateSnapshotCommand,
  DeleteSnapshotCommand,
  DeleteVolumeCommand,
  DescribeSnapshotsCommand,
  DescribeVolumesCommand,
  type EC2Client,
} from "@aws-sdk/client-ec2";

import {
  SESSION_VOLUME_MANAGED_BY,
  SESSION_VOLUME_SESSION_TAG,
  SESSION_VOLUME_SNAPSHOT_MANAGED_BY,
  SESSION_VOLUME_WORLD_TAG,
  type SessionVolume,
} from "../domain/session-volume.ts";
import type { SessionVolumes, SweepSnapshot } from "./session-volume-sweep.ts";

/** The session volume port over EC2: only volumes tagged as Spawnpoint's session volumes. */
export function awsSessionVolumes(ec2: Pick<EC2Client, "send">): SessionVolumes {
  return {
    async list() {
      const volumes: SessionVolume[] = [];
      let NextToken: string | undefined;
      do {
        // Sequential: each page's token comes from the page before.
        const page = await ec2.send(new DescribeVolumesCommand({
          Filters: [{ Name: "tag:ManagedBy", Values: [SESSION_VOLUME_MANAGED_BY] }],
          NextToken,
        }));
        for (const volume of page.Volumes ?? []) {
          if (!volume.VolumeId) continue;
          const tag = (key: string) => volume.Tags?.find((candidate) => candidate.Key === key)?.Value ?? null;
          volumes.push({
            volumeId: volume.VolumeId,
            state: volume.State ?? "unknown",
            createdAtEpochSeconds: Math.floor((volume.CreateTime?.getTime() ?? 0) / 1000),
            sessionId: tag(SESSION_VOLUME_SESSION_TAG),
            worldId: tag(SESSION_VOLUME_WORLD_TAG),
          });
        }
        NextToken = page.NextToken;
      } while (NextToken);
      return volumes;
    },
    async snapshot(volume) {
      const tags = [
        { Key: "ManagedBy", Value: SESSION_VOLUME_SNAPSHOT_MANAGED_BY },
        { Key: SESSION_VOLUME_SESSION_TAG, Value: volume.sessionId ?? "" },
        { Key: SESSION_VOLUME_WORLD_TAG, Value: volume.worldId ?? "" },
      ];
      const created = await ec2.send(new CreateSnapshotCommand({
        VolumeId: volume.volumeId,
        Description: "Session volume kept by the sweep",
        TagSpecifications: [{ ResourceType: "snapshot", Tags: tags }],
      }));
      if (!created.SnapshotId) throw new Error("CreateSnapshot returned no id");
      return created.SnapshotId;
    },
    async delete(volumeId) {
      await ec2.send(new DeleteVolumeCommand({ VolumeId: volumeId }));
    },
    async snapshots() {
      const found: SweepSnapshot[] = [];
      let NextToken: string | undefined;
      do {
        // Sequential: each page's token comes from the page before.
        const page = await ec2.send(new DescribeSnapshotsCommand({
          OwnerIds: ["self"],
          Filters: [{ Name: "tag:ManagedBy", Values: [SESSION_VOLUME_SNAPSHOT_MANAGED_BY] }],
          NextToken,
        }));
        for (const snapshot of page.Snapshots ?? []) {
          if (!snapshot.SnapshotId || !snapshot.VolumeId) continue;
          found.push({
            snapshotId: snapshot.SnapshotId,
            volumeId: snapshot.VolumeId,
            state: snapshot.State ?? "unknown",
            startedAtEpochSeconds: Math.floor((snapshot.StartTime?.getTime() ?? 0) / 1000),
          });
        }
        NextToken = page.NextToken;
      } while (NextToken);
      return found;
    },
    async deleteSnapshot(snapshotId) {
      await ec2.send(new DeleteSnapshotCommand({ SnapshotId: snapshotId }));
    },
  };
}
