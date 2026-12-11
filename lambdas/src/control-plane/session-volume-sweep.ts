import { SESSION_VOLUME_SNAPSHOT_KEEP_SECONDS, sessionVolumeSweepAction, type SessionVolume } from "../domain/session-volume.ts";
import type { LifecycleStore } from "../lifecycle/coordinator.ts";
import { sessionLifecycleKey } from "./world-session.ts";

/** The session volume port: Spawnpoint's tagged volumes and the snapshots the sweep keeps of them. */
export type SessionVolumes = Readonly<{
  list(): Promise<SessionVolume[]>;
  /** Starts a snapshot tagged as the sweep's, with the volume it keeps. */
  snapshot(volume: SessionVolume): Promise<string>;
  delete(volumeId: string): Promise<void>;
  snapshots(): Promise<SweepSnapshot[]>;
  deleteSnapshot(snapshotId: string): Promise<void>;
}>;

export type SweepSnapshot = Readonly<{ snapshotId: string; volumeId: string; state: string; startedAtEpochSeconds: number }>;

export type SessionVolumeSweepResult = Readonly<{ deleted: string[]; survivors: string[]; expiredSnapshots: string[] }>;

type Log = Pick<Console, "info">;

/**
 * ADR-0102: delete each available session volume whose session is not live.
 * Only fleet sessions get a volume, so the world's own record is the one to
 * read. A volume that cannot be deleted, or that stays attached with no live
 * session, survives the sweep and is reported.
 */
export async function sweepSessionVolumes(
  volumes: SessionVolumes,
  lifecycle: Pick<LifecycleStore, "read">,
  nowEpochSeconds: number,
  log: Log,
): Promise<SessionVolumeSweepResult> {
  const deleted: string[] = [];
  const survivors: string[] = [];
  const snapshots = await volumes.snapshots();
  const inspect = async (volume: SessionVolume) => {
    const world = volume.worldId === null ? null : await lifecycle.read(sessionLifecycleKey(volume.worldId, volume.worldId, "fleet"));
    const action = sessionVolumeSweepAction(volume, world?.record ?? null, nowEpochSeconds);
    if (action === "keep") return;
    if (action === "report") {
      survivors.push(`${volume.volumeId}: ${volume.state}, session ${volume.sessionId ?? "untagged"} not live`);
      return;
    }
    // A volume goes only once a completed snapshot keeps it: the sweep cannot
    // see whether the world's last save reached S3. The next sweep deletes it.
    const kept = snapshots.filter((snapshot) => snapshot.volumeId === volume.volumeId);
    try {
      const completed = kept.find((snapshot) => snapshot.state === "completed");
      if (completed === undefined) {
        if (!kept.some((snapshot) => snapshot.state === "pending")) {
          log.info("keeping orphaned session volume as", await volumes.snapshot(volume), volume.volumeId);
        }
        return;
      }
      await volumes.delete(volume.volumeId);
      deleted.push(volume.volumeId);
      log.info("deleted orphaned session volume", volume.volumeId, volume.sessionId, "kept as", completed.snapshotId);
    } catch (error) {
      survivors.push(`${volume.volumeId}: delete failed, ${error instanceof Error ? error.name : "unknown error"}`);
    }
  };
  await Promise.all((await volumes.list()).map(inspect));
  const expiredSnapshots: string[] = [];
  const expired = snapshots.filter((snapshot) => snapshot.state !== "pending" && nowEpochSeconds - snapshot.startedAtEpochSeconds >= SESSION_VOLUME_SNAPSHOT_KEEP_SECONDS);
  await Promise.all(expired.map(async (snapshot) => {
    try {
      await volumes.deleteSnapshot(snapshot.snapshotId);
      expiredSnapshots.push(snapshot.snapshotId);
    } catch (error) {
      survivors.push(`${snapshot.snapshotId}: expired snapshot delete failed, ${error instanceof Error ? error.name : "unknown error"}`);
    }
  }));
  return { deleted, survivors, expiredSnapshots };
}
