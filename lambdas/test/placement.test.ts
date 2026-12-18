import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_SLOTS,
  PlacementConflict,
  SYSTEM_RESERVE_MIB,
  accepts,
  capacity,
  drainDecision,
  fleetRoomMiB,
  headroomLaunch,
  holdsHeadroom,
  isClosed,
  markReady,
  markStopped,
  markTerminating,
  newHost,
  place,
  placementCandidates,
  portsForSlot,
  release,
  remaining,
  requirementsFor,
  reserve,
  setClosed,
  spotEligible,
} from "../src/domain/placement.ts";
import type { Footprint, HostRecord, HostShape } from "../src/domain/placement.ts";

const NOW = 1_789_000_000;

// What EC2 answered a launch with; the module never chooses among these.
const SHAPES: readonly HostShape[] = [
  { instanceType: "m7i-flex.large", memoryMiB: 8 * 1024, vcpu: 2 },
  { instanceType: "r7i.large", memoryMiB: 16 * 1024, vcpu: 2 },
  { instanceType: "r7i.xlarge", memoryMiB: 32 * 1024, vcpu: 4 },
  { instanceType: "r7i.2xlarge", memoryMiB: 64 * 1024, vcpu: 8 },
];

const MODDED: Footprint = { memoryMiB: 6 * 1024, cores: 1 };
const FACTORIO: Footprint = { memoryMiB: 2 * 1024, cores: 0.5 };
const VANILLA: Footprint = { memoryMiB: 3 * 1024, cores: 0.5 };

function readyHost(hostId: string, shape: HostShape): HostRecord {
  return markReady(newHost(hostId, shape, NOW), NOW + 1);
}

test("a host's capacity leaves room for the system", () => {
  const room = capacity(SHAPES[0]!);
  assert.equal(room.memoryMiB, 8 * 1024 - SYSTEM_RESERVE_MIB);
  assert.equal(room.cores, 1.5);
});

test("with no host up, a launch asks for the footprint beside the system, and names no type", () => {
  assert.deepEqual(place([], MODDED, "techno"), { kind: "launch", requirements: { memoryMiB: 6 * 1024 + SYSTEM_RESERVE_MIB, vcpu: 2 } });
  assert.deepEqual(requirementsFor(FACTORIO), { memoryMiB: 2 * 1024 + SYSTEM_RESERVE_MIB, vcpu: 1 });
  assert.deepEqual(requirementsFor({ memoryMiB: 70 * 1024, cores: 3.5 }), { memoryMiB: 70 * 1024 + SYSTEM_RESERVE_MIB, vcpu: 4 });
});

test("headroom keeps room free only while something runs, and names what to launch when it is short", () => {
  const idle = readyHost("i-1", SHAPES[0]!);
  assert.equal(headroomLaunch([idle], 8 * 1024), null);
  const busy = reserve(idle, { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  assert.equal(fleetRoomMiB([busy]), 1024);
  assert.deepEqual(headroomLaunch([busy], 8 * 1024), { memoryMiB: 8 * 1024 + SYSTEM_RESERVE_MIB, vcpu: 1 });
  assert.equal(headroomLaunch([busy], 0), null);

  const spare = readyHost("i-2", SHAPES[1]!);
  assert.equal(headroomLaunch([busy, spare], 8 * 1024), null);
  assert.equal(holdsHeadroom([busy, spare], spare, 8 * 1024), true);
  assert.equal(holdsHeadroom([busy, spare, readyHost("i-3", SHAPES[1]!)], spare, 8 * 1024), false);
  assert.equal(holdsHeadroom([release(busy, "s1", NOW + 3), spare], spare, 8 * 1024), false);

  // An empty host that is the fleet's headroom is kept past any grace period.
  const emptied = release(reserve(spare, { sessionId: "s9", worldId: "w", footprint: FACTORIO, policy: "cold" }, NOW + 4), "s9", NOW + 5);
  assert.equal(drainDecision(emptied, NOW + 5000, 600, true), "keep");
  assert.equal(drainDecision(emptied, NOW + 5000, 600, false), "stop", "a configured host stops; only a launched one is terminated");
});

test("a host with room is reused rather than a new one launched, and the tightest fit wins", () => {
  const roomy = readyHost("i-roomy", SHAPES[2]!);
  const tight = reserve(readyHost("i-tight", SHAPES[1]!), { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  assert.equal(remaining(tight).memoryMiB, 15 * 1024 - 6 * 1024);
  // Factorio fits both; the r7i.large with a Minecraft on it has less left over.
  assert.deepEqual(place([roomy, tight], FACTORIO, "factorio"), { kind: "reuse", hostId: "i-tight" });
  // A modded Minecraft no longer fits beside the first one; the roomy host takes it.
  assert.deepEqual(place([roomy, tight], MODDED, "magic"), { kind: "reuse", hostId: "i-roomy" });
});

test("a closed host takes no new session and counts as no room, and the sessions on it stay (ADR-0126)", () => {
  const busy = reserve(readyHost("i-busy", SHAPES[2]!), { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  const closed = setClosed(busy, true, NOW + 3);
  assert.equal(isClosed(closed), true);
  assert.equal(closed.reservations.length, 1);
  assert.equal(closed.version, busy.version + 1);
  assert.equal(accepts(closed, FACTORIO, "factorio"), false);
  assert.equal(fleetRoomMiB([closed]), 0);
  assert.equal(place([closed], FACTORIO, "factorio").kind, "launch");
  assert.equal(setClosed(closed, true, NOW + 4), closed, "closing a closed host changes nothing");
  const reopened = setClosed(closed, false, NOW + 5);
  assert.equal(isClosed(reopened), false);
  assert.equal(accepts(reopened, FACTORIO, "factorio"), true);
  assert.equal(isClosed(busy), false, "a record written before closing existed reads as open");
});

test("the smallest host launches a second modded world beside nothing: a full host is not a candidate", () => {
  const first = reserve(readyHost("i-1", SHAPES[0]!), { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  assert.deepEqual(place([first], MODDED, "magic"), { kind: "launch", requirements: requirementsFor(MODDED) });
  // Two gigabytes do not fit either: 6 + 2 is more than 8 minus the reserve.
  assert.deepEqual(place([first], FACTORIO, "factorio"), { kind: "launch", requirements: requirementsFor(FACTORIO) });
  assert.deepEqual(place([first], { memoryMiB: 1024, cores: 0.5 }, "tiny"), { kind: "reuse", hostId: "i-1" });
});

test("reservations take the lowest free slot, and a slot names the ports", () => {
  let host = readyHost("i-1", SHAPES[3]!);
  host = reserve(host, { sessionId: "s1", worldId: "a", footprint: FACTORIO, policy: "cold" }, NOW + 2);
  host = reserve(host, { sessionId: "s2", worldId: "b", footprint: FACTORIO, policy: "cold" }, NOW + 3);
  host = release(host, "s1", NOW + 4);
  host = reserve(host, { sessionId: "s3", worldId: "c", footprint: FACTORIO, policy: "cold" }, NOW + 5);
  assert.deepEqual(host.reservations.map((reservation) => [reservation.sessionId, reservation.slot]), [["s2", 1], ["s3", 0]]);

  const minecraft = { game: 25565, probe: 25575 };
  const factorio = { game: 34197, probe: 27015 };
  assert.deepEqual(portsForSlot(minecraft, 0), minecraft);
  assert.deepEqual(portsForSlot(factorio, 0), factorio);
  assert.deepEqual(portsForSlot(minecraft, 1), { game: 30010, probe: 30011 });
  assert.deepEqual(portsForSlot(factorio, 2), { game: 30020, probe: 30021 });
  assert.throws(() => portsForSlot(minecraft, MAX_SLOTS), /slot must be/);
});

test("every port on a host is distinct, across slots and across games", () => {
  const games = [{ game: 25565, probe: 25575 }, { game: 34197, probe: 27015 }, { game: 16261, probe: 27015 }];
  const seen = new Map<number, string>();
  for (let slot = 0; slot < MAX_SLOTS; slot += 1) {
    // Slot zero is one game's defaults; every other slot's window is game-independent.
    const ports = slot === 0 ? [portsForSlot(games[0]!, 0)] : games.map((game) => portsForSlot(game, slot));
    for (const pair of ports) {
      for (const port of [pair.game, pair.probe]) {
        assert.equal(seen.has(port) && seen.get(port) !== `slot ${slot}`, false, `port ${port} reused by slot ${slot}`);
        seen.set(port, `slot ${slot}`);
        assert.ok(port < 65536);
      }
    }
  }
});

test("candidates are ranked best fit first, so a lost write falls through to the next host", () => {
  const roomy = readyHost("i-roomy", SHAPES[2]!);
  const tight = reserve(readyHost("i-tight", SHAPES[1]!), { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  const full = reserve(readyHost("i-full", SHAPES[0]!), { sessionId: "s2", worldId: "magic", footprint: MODDED, policy: "cold" }, NOW + 2);
  assert.deepEqual(placementCandidates([full, roomy, tight], FACTORIO, "factorio").map((host) => host.hostId), ["i-tight", "i-roomy"]);
  assert.deepEqual(placementCandidates([full], FACTORIO, "factorio"), []);
});

test("a reservation that does not fit is refused, in memory and in cores", () => {
  const host = readyHost("i-1", SHAPES[0]!);
  assert.throws(() => reserve(host, { sessionId: "s1", worldId: "w", footprint: { memoryMiB: 7 * 1024 + 1, cores: 1 }, policy: "cold" }, NOW + 2), PlacementConflict);
  assert.throws(() => reserve(host, { sessionId: "s1", worldId: "w", footprint: { memoryMiB: 1024, cores: 2 }, policy: "cold" }, NOW + 2), PlacementConflict);
  const placed = reserve(host, { sessionId: "s1", worldId: "w", footprint: VANILLA, policy: "cold" }, NOW + 2);
  assert.throws(() => reserve(placed, { sessionId: "s1", worldId: "w", footprint: VANILLA, policy: "cold" }, NOW + 3), PlacementConflict);
  assert.throws(() => reserve(newHost("i-2", SHAPES[0]!, NOW), { sessionId: "s9", worldId: "w", footprint: VANILLA, policy: "cold" }, NOW + 2), PlacementConflict);
});

test("the last session leaving starts the drain, and a start inside the grace period cancels it", () => {
  let host = readyHost("i-1", SHAPES[1]!);
  host = reserve(host, { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  host = reserve(host, { sessionId: "s2", worldId: "factorio", footprint: FACTORIO, policy: "cold" }, NOW + 3);
  host = release(host, "s1", NOW + 100);
  assert.equal(host.state, "ready");
  host = release(host, "s2", NOW + 200);
  assert.equal(host.state, "draining");
  assert.equal(host.drainingSinceEpochSeconds, NOW + 200);
  assert.equal(drainDecision(host, NOW + 500, 600), "keep");
  // The configured host is Terraform's: it stops, as it always has, and is never terminated.
  assert.equal(host.provenance, "configured");
  assert.equal(drainDecision(host, NOW + 800, 600), "stop");

  const revived = reserve(host, { sessionId: "s3", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 500);
  assert.equal(revived.state, "ready");
  assert.equal(revived.drainingSinceEpochSeconds, null);
  assert.equal(drainDecision(revived, NOW + 5000, 600), "keep");
  assert.throws(() => markTerminating(revived, NOW + 5000), PlacementConflict);
});

test("a launched host nobody kept is terminated after its grace period; a launched warm host stops", () => {
  let launched = markReady(newHost("i-fleet", SHAPES[1]!, NOW, "launched"), NOW + 1);
  assert.equal(launched.state, "draining", "a launched host nobody has reached yet is on the clock");
  assert.equal(drainDecision(launched, NOW + 1 + 600, 600), "terminate");
  launched = reserve(launched, { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2);
  launched = release(launched, "s1", NOW + 100);
  assert.equal(drainDecision(launched, NOW + 100 + 600, 600), "terminate");
  assert.equal(markTerminating(launched, NOW + 800).state, "terminating");
  let warm = markReady(newHost("i-warm", SHAPES[1]!, NOW, "launched"), NOW + 1);
  warm = release(reserve(warm, { sessionId: "s2", worldId: "techno", footprint: MODDED, policy: "warm" }, NOW + 2), "s2", NOW + 100);
  assert.equal(drainDecision(warm, NOW + 100 + 600, 600), "stop");
});

test("a stopped warm host is kept for its retention, then terminated; a configured host is never let go", () => {
  let warm = markReady(newHost("i-warm", SHAPES[1]!, NOW, "launched"), NOW + 1);
  warm = release(reserve(warm, { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "warm" }, NOW + 2), "s1", NOW + 100);
  const stopped = markStopped(warm, NOW + 700);
  const day = 24 * 3600;
  assert.equal(drainDecision(stopped, NOW + 700 + 6 * day, 600), "keep", "inside the seven-day default");
  assert.equal(drainDecision(stopped, NOW + 700 + 7 * day, 600), "terminate");
  assert.equal(drainDecision(stopped, NOW + 700 + 3600, 600, false, 3600), "terminate", "the retention is a setting");
  assert.equal(drainDecision(stopped, NOW + 700 + 7 * day, 600, true), "terminate", "a stopped host is nobody's headroom");
  assert.equal(markTerminating(stopped, NOW + 700 + 7 * day).state, "terminating");

  // The world came back to its warm host before the retention ran out.
  const revived = reserve(stopped, { sessionId: "s2", worldId: "techno", footprint: MODDED, policy: "warm" }, NOW + 800);
  assert.equal(drainDecision(revived, NOW + 700 + 30 * day, 600), "keep");

  let configured = readyHost("i-configured", SHAPES[0]!);
  configured = markStopped(release(reserve(configured, { sessionId: "s3", worldId: "techno", footprint: MODDED, policy: "cold" }, NOW + 2), "s3", NOW + 100), NOW + 800);
  assert.equal(drainDecision(configured, NOW + 365 * day, 600), "keep", "Terraform's host holds the legacy worlds");
});

test("a warm world's host stops instead of terminating, and is a candidate for that world only", () => {
  let host = readyHost("i-1", SHAPES[0]!);
  host = reserve(host, { sessionId: "s1", worldId: "techno", footprint: MODDED, policy: "warm" }, NOW + 2);
  host = release(host, "s1", NOW + 100);
  assert.equal(host.keptWorldId, "techno");
  assert.equal(drainDecision(host, NOW + 100 + 600, 600), "stop");
  host = markStopped(host, NOW + 700);
  assert.equal(host.state, "stopped");

  assert.deepEqual(place([host], MODDED, "techno"), { kind: "reuse", hostId: "i-1" });
  assert.deepEqual(place([host], MODDED, "magic"), { kind: "launch", requirements: requirementsFor(MODDED) });
  assert.throws(() => reserve(host, { sessionId: "s2", worldId: "magic", footprint: MODDED, policy: "cold" }, NOW + 800), PlacementConflict);

  const restarted = markReady(host, NOW + 900);
  const again = reserve(restarted, { sessionId: "s3", worldId: "techno", footprint: MODDED, policy: "warm" }, NOW + 901);
  assert.equal(again.keptWorldId, null);
  assert.equal(again.state, "ready");
});

test("every transition moves the version, so a stale writer loses", () => {
  const created = newHost("i-1", SHAPES[0]!, NOW, "launched");
  const ready = markReady(created, NOW + 1);
  const placed = reserve(ready, { sessionId: "s1", worldId: "w", footprint: VANILLA, policy: "cold" }, NOW + 2);
  const drained = release(placed, "s1", NOW + 3);
  const gone = markTerminating(drained, NOW + 4);
  assert.deepEqual([created, ready, placed, drained, gone].map((host) => host.version), [0, 1, 2, 3, 4]);
  assert.equal(gone.state, "terminating");
  assert.throws(() => release(gone, "s1", NOW + 5), PlacementConflict);
});

test("a pinned slot must be free: a world that needs slot zero waits for it or goes elsewhere", () => {
  const host = reserve(readyHost("i-1", SHAPES[3]!), { sessionId: "s1", worldId: "a", footprint: FACTORIO, policy: "cold" }, NOW + 2);
  assert.equal(accepts(host, FACTORIO, "b"), true);
  assert.equal(accepts(host, FACTORIO, "b", 0), false, "slot zero is taken");
  assert.throws(() => reserve(host, { sessionId: "s2", worldId: "b", footprint: FACTORIO, policy: "cold", slot: 0 }, NOW + 3), PlacementConflict);
  const other = reserve(readyHost("i-2", SHAPES[3]!), { sessionId: "s3", worldId: "c", footprint: FACTORIO, policy: "cold", slot: 0 }, NOW + 4);
  assert.equal(other.reservations[0]?.slot, 0);
  assert.deepEqual(placementCandidates([host, other], FACTORIO, "d", 0), [], "neither host has slot zero free");
  assert.deepEqual(place([host, readyHost("i-3", SHAPES[0]!)], FACTORIO, "d", 0), { kind: "reuse", hostId: "i-3" });
});

test("spot eligibility and a Spot host's acceptance (ADR-0102)", () => {
  assert.equal(spotEligible("cold", true), true);
  assert.equal(spotEligible("warm", true), false);
  assert.equal(spotEligible("cold", false), false);
  const spot = markReady(newHost("i-spot", { instanceType: "r7i.large", memoryMiB: 16 * 1024, vcpu: 2 }, 1, "launched", "spot"), 2);
  const footprint = { memoryMiB: 1024, cores: 0.5 };
  assert.equal(accepts(spot, footprint, "w"), false);
  assert.equal(accepts(spot, footprint, "w", undefined, true), true);
  assert.throws(() => newHost("i-c", { instanceType: "m7i.large", memoryMiB: 8192, vcpu: 2 }, 1, "configured", "spot"), /only a launched host/);
});
