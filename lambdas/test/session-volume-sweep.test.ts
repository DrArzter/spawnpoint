import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { sweepSessionVolumes, type SessionVolumes, type SweepSnapshot } from "../src/control-plane/session-volume-sweep.ts";
import {
  SESSION_VOLUME_MANAGED_BY,
  SESSION_VOLUME_SESSION_TAG,
  SESSION_VOLUME_SNAPSHOT_MANAGED_BY,
  sessionVolumeSweepAction,
  type SessionVolume,
} from "../src/domain/session-volume.ts";
import type { LifecycleRecord } from "../src/domain/lifecycle.ts";

const NOW = 1_790_000_000;
const HOUR = 3600;

function volume(overrides: Partial<SessionVolume> = {}): SessionVolume {
  return { volumeId: "vol-0123456789abcdef0", state: "available", createdAtEpochSeconds: NOW - 2 * HOUR, sessionId: "s1", worldId: "w1", ...overrides };
}

test("an available volume whose session is not live is deleted; a live or young one is kept", () => {
  assert.equal(sessionVolumeSweepAction(volume(), null, NOW), "delete", "no record at all");
  assert.equal(sessionVolumeSweepAction(volume(), { activeSessionId: null }, NOW), "delete", "the world is at rest");
  assert.equal(sessionVolumeSweepAction(volume(), { activeSessionId: "s2" }, NOW), "delete", "a later session runs");
  assert.equal(sessionVolumeSweepAction(volume(), { activeSessionId: "s1" }, NOW), "keep", "its own session runs");
  assert.equal(sessionVolumeSweepAction(volume({ createdAtEpochSeconds: NOW - 60 }), null, NOW), "keep", "a start may still be making it");
});

test("an attached orphan waits for its host to go, then is reported; an untagged one is reported", () => {
  assert.equal(sessionVolumeSweepAction(volume({ state: "in-use" }), null, NOW), "keep");
  assert.equal(sessionVolumeSweepAction(volume({ state: "in-use", createdAtEpochSeconds: NOW - 5 * HOUR }), null, NOW), "report");
  assert.equal(sessionVolumeSweepAction(volume({ state: "in-use", createdAtEpochSeconds: NOW - 5 * HOUR }), { activeSessionId: "s1" }, NOW), "keep");
  assert.equal(sessionVolumeSweepAction(volume({ sessionId: null }), null, NOW), "report");
});

function fakeVolumes(
  list: SessionVolume[],
  failing = new Set<string>(),
  kept: SweepSnapshot[] = [],
): SessionVolumes & { deleted: string[]; snapshotted: string[]; deletedSnapshots: string[] } {
  const deleted: string[] = [];
  const snapshotted: string[] = [];
  const deletedSnapshots: string[] = [];
  return {
    deleted,
    snapshotted,
    deletedSnapshots,
    list: async () => list,
    snapshot: async (volume) => {
      snapshotted.push(volume.volumeId);
      return `snap-${volume.volumeId}`;
    },
    delete: async (id) => {
      if (failing.has(id)) throw Object.assign(new Error("denied"), { name: "UnauthorizedOperation" });
      deleted.push(id);
    },
    snapshots: async () => kept,
    deleteSnapshot: async (id) => { deletedSnapshots.push(id); },
  };
}

function lifecycle(records: Record<string, Partial<LifecycleRecord>>) {
  const reads: string[] = [];
  return {
    reads,
    read: async (serverId: string) => {
      reads.push(serverId);
      const record = records[serverId];
      return record ? { revision: 1, record: record as LifecycleRecord } : null;
    },
  };
}

test("the sweep reads the world's own record and deletes only orphans a completed snapshot keeps", async () => {
  const volumes = fakeVolumes([
    volume({ volumeId: "vol-live", sessionId: "s1", worldId: "w1" }),
    volume({ volumeId: "vol-orphan", sessionId: "s9", worldId: "w2" }),
  ], new Set(), [{ snapshotId: "snap-1", volumeId: "vol-orphan", state: "completed", startedAtEpochSeconds: NOW - HOUR }]);
  const records = lifecycle({ "world#w1": { activeSessionId: "s1" }, "world#w2": { activeSessionId: null } });
  const result = await sweepSessionVolumes(volumes, records, NOW, { info: () => {} });
  assert.deepEqual(volumes.snapshotted, []);
  assert.deepEqual(volumes.deleted, ["vol-orphan"]);
  assert.deepEqual(result, { deleted: ["vol-orphan"], survivors: [], expiredSnapshots: [] });
  assert.deepEqual(records.reads.sort(), ["world#w1", "world#w2"]);
});

test("a volume that cannot be deleted or stays attached survives the sweep and is reported", async () => {
  const volumes = fakeVolumes([
    volume({ volumeId: "vol-denied" }),
    volume({ volumeId: "vol-stuck", state: "in-use", createdAtEpochSeconds: NOW - 5 * HOUR }),
  ], new Set(["vol-denied"]), [{ snapshotId: "snap-d", volumeId: "vol-denied", state: "completed", startedAtEpochSeconds: NOW - HOUR }]);
  const result = await sweepSessionVolumes(volumes, lifecycle({}), NOW, { info: () => {} });
  assert.deepEqual(result.deleted, []);
  assert.equal(result.survivors.length, 2);
  assert.match(result.survivors.join(";"), /vol-denied: delete failed, UnauthorizedOperation/);
  assert.match(result.survivors.join(";"), /vol-stuck: in-use/);
});

test("the tag values are the ones Terraform renders into the workflows and IAM", async () => {
  const terraform = await readFile(new URL("../../infra/terraform-operations/session-volume.tf", import.meta.url), "utf8");
  assert.match(terraform, new RegExp(`session_volume_managed_by\\s*=\\s*"${SESSION_VOLUME_MANAGED_BY}"`));
  assert.match(terraform, new RegExp(`session_volume_session_tag\\s*=\\s*"${SESSION_VOLUME_SESSION_TAG}"`));
  assert.match(terraform, new RegExp(`session_volume_snapshot_managed_by\\s*=\\s*"${SESSION_VOLUME_SNAPSHOT_MANAGED_BY}"`));
});

test("the sweep's own snapshots go after fourteen days", async () => {
  const volumes = fakeVolumes([], new Set(), [
    { snapshotId: "snap-old", volumeId: "vol-gone", state: "completed", startedAtEpochSeconds: NOW - 15 * 24 * HOUR },
    { snapshotId: "snap-new", volumeId: "vol-gone", state: "completed", startedAtEpochSeconds: NOW - 13 * 24 * HOUR },
  ]);
  const result = await sweepSessionVolumes(volumes, lifecycle({}), NOW, { info: () => {} });
  assert.deepEqual(volumes.deletedSnapshots, ["snap-old"]);
  assert.deepEqual(result.expiredSnapshots, ["snap-old"]);
});

test("an orphan is first kept as a snapshot and goes only once that snapshot is complete", async () => {
  const fresh = fakeVolumes([volume({ volumeId: "vol-a" })]);
  await sweepSessionVolumes(fresh, lifecycle({}), NOW, { info: () => {} });
  assert.deepEqual([fresh.snapshotted, fresh.deleted], [["vol-a"], []]);
  const pending = fakeVolumes([volume({ volumeId: "vol-a" })], new Set(), [{ snapshotId: "snap-a", volumeId: "vol-a", state: "pending", startedAtEpochSeconds: NOW - 60 }]);
  await sweepSessionVolumes(pending, lifecycle({}), NOW, { info: () => {} });
  assert.deepEqual([pending.snapshotted, pending.deleted], [[], []], "a pending snapshot is waited for, not started again");
});
