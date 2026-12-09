import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { attentionRows } from "../src/core/attention.ts";
import { stopFailureText } from "../src/core/status.ts";
import type { WorldRow } from "../src/core/models.ts";
import { aGame, aWorld } from "./support/fixtures.ts";

// Plan step 6: Needs attention lists a failed build, a stop that did not finish, a release behind and the access
// requests, each by its own permission.

const failedPreset = { id: "skyblock", displayName: "Skyblock", repository: "", commit: "", profileDigest: "", releases: [], buildStatus: "failed", latestRelease: null, buildAvailable: true, build: { release: "1.0", attempt: 1, state: "failed", requestedAt: "2026-11-20T10:00:00Z", profileDigest: "" } } as never;
// Older than its preset's latest, but set to what it runs: no drift.
const older = aWorld({ id: "survival", displayName: "Survival", release: { state: "available", generationId: null, activeRelease: "1.2", desiredRelease: "1.2" }, preset: { id: "industrial", latestRelease: "1.3" } as never });
// Never started: it runs no release, so it has none to drift from.
const fresh = aWorld({ id: "sandbox", displayName: "Sandbox", release: { state: "available", generationId: null, activeRelease: null, desiredRelease: "1.2", runCount: 0 } });
// Set to a release it does not run: drift.
const drifting = aWorld({ id: "island", displayName: "Island", release: { state: "available", generationId: null, activeRelease: "2.0.55", desiredRelease: "2.0.60" } });
const stuck = aWorld({ id: "creative", displayName: "Creative", placement: "fleet", session: { serverId: "world#creative", desiredState: "stopped", observedState: "stopping", activeSessionId: "s", activeWorldId: "creative", idle: null, stopFailure: { reason: "save_failed", atEpochSeconds: 0 }, updatedAtEpochSeconds: 0 } as never });
const game = aGame({ id: "minecraft", displayName: "Minecraft", presets: [failedPreset], worlds: [older, fresh, drifting, stuck] });
const stopAgain = { id: "session.stop", label: "Stop", run: () => undefined };
const retry = { id: "release.build", label: "Retry build", run: () => undefined };
const requests = { status: "ready" as const, value: [
  { id: "telegram:1", displayName: "Jordan", platform: "telegram", account: "@jordan", since: "2026-11-20T09:00:00Z", photoUrl: null },
  { id: "telegram:2", displayName: "Riley", platform: "telegram", account: "@riley", since: "2026-11-21T09:00:00Z", photoUrl: null },
] };
const input = (granted: readonly string[], loading = false) => ({
  games: [game], snapshot: { games: [game], operations: [], hosts: [] } as never, granted: new Set(granted),
  requests: loading ? { status: "loading" as const } : requests,
  worldRow: () => ({ sessionAction: () => stopAgain }) as unknown as WorldRow,
  buildAction: () => retry,
});

test("Needs attention: a stop that did not finish, a failed build, release drift, then one access row; each with its reason in words and at most one action", () => {
  const rows = attentionRows(input(["status.read", "release.read", "access.manage"]));
  assert.equal(rows?.status, "ready");
  const value = rows?.status === "ready" ? rows.value : [];
  assert.deepEqual(value.map((row) => [row.id, row.status.kind, row.subject, row.reason, row.action?.id ?? null]), [
    ["stop:minecraft:creative", "error", "Creative", stopFailureText("save_failed"), "session.stop"],
    ["build:minecraft:skyblock", "error", "Skyblock", "Build of 1.0 failed", "release.build"],
    ["release:minecraft:island", "warning", "Island", "Runs 2.0.55; set to 2.0.60", null],
    ["access", "pending", "2 access requests", "Newest from Riley", null],
  ]);
  assert.equal(value[3]?.href, "#/access/users/requests/telegram%3A2", "the access row opens Access at the newest request");
  assert.equal(value[2]?.href, "#/worlds/minecraft/island/releases");
  assert.ok(!value.some((row) => row.id.endsWith(":survival") || row.id.endsWith(":sandbox")), "older than the latest, or never started: no drift");
});

test("Needs attention: each row by its own permission", () => {
  assert.equal(attentionRows(input(["status.read"])), null, "no release.read and no access.manage: no card");
  const access = attentionRows(input(["access.manage"]));
  assert.deepEqual(access?.status === "ready" ? access.value.map((row) => row.id) : [], ["access"], "access.manage alone: the access row only");
  const releases = attentionRows(input(["release.read"]));
  assert.deepEqual(releases?.status === "ready" ? releases.value.map((row) => row.id) : [], ["build:minecraft:skyblock", "release:minecraft:island"], "release.read: builds and releases; stops need status.read");
  assert.equal(attentionRows(input(["release.read", "access.manage"], true))?.status, "loading", "the requests still load: the card holds its skeleton");
});

test("Needs attention: while the requests load, the skeleton draws at least the rows the snapshot already gives", () => {
  const loading = attentionRows(input(["status.read", "release.read", "access.manage"], true));
  assert.deepEqual(loading, { status: "loading", least: 3 }, "a stop, a failed build and a drift are known; the access row is not yet");
});
