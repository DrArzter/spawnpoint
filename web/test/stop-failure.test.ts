import "./support/browser.ts";

import assert from "node:assert/strict";
import { test } from "node:test";

import { unsettled } from "../src/core/live-state.ts";
import { sessionStatus } from "../src/core/status.ts";
import { buildWorldRow, sessionControlAvailability, sessionDetails, worldNotices } from "../src/core/worlds.ts";
import type { ControlPlaneSnapshot, Game, World, WorldSession } from "../src/model.ts";
import { deriveSharedHostSession, failedStop, operationsBlockingWorld } from "../src/session.ts";
import { NO_PENDING } from "../src/shell/actions.ts";
import { t } from "../src/i18n/index.ts";

// ADR-0110: a stop that failed leaves the session stopping, so it stays fenced.
// The panel shows it failed, with its reason, and offers Stop again: never progress.

const FAILURE = { reason: "save_failed" as const, atEpochSeconds: 100 };

function stopping(serverId: string, worldId: string, stopFailure: WorldSession["stopFailure"]): WorldSession {
  return {
    serverId, desiredState: "stopped", observedState: "stopping", activeSessionId: `session-${worldId}`, activeWorldId: worldId,
    idle: null, stopFailure, updatedAtEpochSeconds: 100,
  };
}

function world(id: string, placement: World["placement"], session: WorldSession | null): World {
  return {
    id, displayName: id, profileId: id, sessionControlAvailable: true, connectivity: "route53", placement, auth: "game",
    materialization: "existing", wipes: [], preset: null, connectionAddress: null,
    release: { state: "available", generationId: null, desiredRelease: "1.2", activeRelease: "1.2" },
    session, gameSettings: { values: {}, updatedAt: null },
  } as World;
}

const failedFleet = world("alpha", "fleet", stopping("world#alpha", "alpha", FAILURE));
const fleetGame = { id: "minecraft", code: "MC", displayName: "Minecraft", lifecycle: null, presets: [], worlds: [failedFleet] } as unknown as Game;

function snapshot(games: Game[], operations: ControlPlaneSnapshot["operations"] = [], hostState: "running" | "stopped" = "stopped"): ControlPlaneSnapshot {
  return {
    observedAt: "2026-12-03T00:00:00.000Z",
    games,
    hosts: [{ id: "i-shared", name: "Shared host", state: hostState, provenance: "configured" }],
    operations,
    deployment: { placement: "fleet", launchEnabled: true, dnsAvailable: true },
  } as ControlPlaneSnapshot;
}

const stop = (worldId: string) => ({ id: "stop-2", type: "stop" as const, status: "running" as const, startedAt: "2026-12-03T00:00:00.000Z", worldId });

test("a failed stop is the world's own, and over only while no operation holds the world", () => {
  assert.deepEqual(failedStop(fleetGame, failedFleet, []), FAILURE);
  assert.equal(failedStop(fleetGame, failedFleet, [stop("alpha")]), null, "a stop again shows as stopping");
  const plain = world("beta", "fleet", stopping("world#beta", "beta", null));
  assert.equal(failedStop(fleetGame, plain, []), null, "a stop still running has no failure");
  const ready = world("gamma", "fleet", { ...stopping("world#gamma", "gamma", FAILURE), observedState: "ready", desiredState: "running" });
  assert.equal(failedStop(fleetGame, ready, []), null, "only a stopping session");
});

test("the status of a failed stop is an error with its own words, never stopping", () => {
  assert.deepEqual(sessionStatus("stopping", FAILURE), { kind: "error", label: t("world.stopFailed") });
  assert.equal(sessionStatus("stopping").kind, "progress");
  assert.equal(sessionStatus("running", FAILURE).kind, "ok", "a failure means nothing outside stopping");
});

test("the world page gives the reason in one error notice; the pill alone says the stop failed", () => {
  const notices = worldNotices(failedFleet, FAILURE);
  assert.deepEqual(notices, [{ id: "stop-failed", tone: "error", title: t("world.stopFailureSaveFailed") }]);
  assert.deepEqual(worldNotices(failedFleet), []);
});

test("the world row and the session detail show the failure, and a stop again shows progress", () => {
  const opts = (operations: ControlPlaneSnapshot["operations"]) => {
    const snap = snapshot([fleetGame], operations);
    return { fleet: true, sharedSession: deriveSharedHostSession(snap), granted: new Set<string>(), pending: NO_PENDING, callbacks: {} as never, snapshot: snap };
  };
  assert.equal(buildWorldRow(fleetGame, failedFleet, opts([])).status.kind, "error");
  assert.equal(buildWorldRow(fleetGame, failedFleet, opts([stop("alpha")])).status.kind, "progress");

  const snap = snapshot([fleetGame]);
  const [detail] = sessionDetails(fleetGame, failedFleet, deriveSharedHostSession(snap), snap, "stopping", true);
  assert.deepEqual(detail?.value, { type: "status", status: { kind: "error", label: t("world.stopFailed") } });
  assert.equal(detail?.explain, t("world.stopFailureSaveFailed"));
});

test("a failed stop offers Stop again on a fleet world and on a configured one", () => {
  const snap = snapshot([fleetGame]);
  const fleet = sessionControlAvailability(failedFleet, fleetGame, deriveSharedHostSession(snap), true, false, true, operationsBlockingWorld(snap, failedFleet));
  assert.deepEqual(fleet, { action: "stop", disabled: false, hint: t("world.stopDidNotFinish") });

  const configured = world("home", "configured", null);
  const configuredGame = { id: "factorio", code: "FA", displayName: "Factorio", lifecycle: stopping("factorio", "home", FAILURE), presets: [], worlds: [configured] } as unknown as Game;
  const hosted = snapshot([configuredGame], [], "running");
  const shared = deriveSharedHostSession(hosted);
  assert.equal(shared.state, "stopping");
  const retry = sessionControlAvailability(configured, configuredGame, shared, true, false, false, operationsBlockingWorld(hosted, configured));
  assert.deepEqual(retry, { action: "stop", disabled: false, hint: t("world.stopDidNotFinish") });

  const running = snapshot([configuredGame], [stop("home")], "running");
  const held = sessionControlAvailability(configured, configuredGame, deriveSharedHostSession(running), true, false, false, operationsBlockingWorld(running, configured));
  assert.equal(held.disabled, true, "a stop in progress holds the world");
});

test("a failed stop is settled: the panel stops polling for it", () => {
  assert.equal(unsettled(snapshot([fleetGame])), false);
  const pending = { ...fleetGame, worlds: [world("alpha", "fleet", stopping("world#alpha", "alpha", null))] } as Game;
  assert.equal(unsettled(snapshot([pending])), true);
});
