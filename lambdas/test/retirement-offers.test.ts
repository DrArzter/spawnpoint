import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReleaseItemState } from "../src/control-plane/release-objects.ts";
import type { RetirementRequest } from "../src/control-plane/release-retirement.ts";
import { offerReleases, offerReleasesOfRemovedPreset, type RemovedPresetPorts } from "../src/control-plane/retirement-offers.ts";

function recorder(failing: readonly string[] = []) {
  const sent: RetirementRequest[] = [];
  return {
    sent,
    offer: async (request: RetirementRequest) => {
      if (failing.includes(request.release)) throw new Error("queue down");
      sent.push(request);
    },
  };
}

test("each release is offered with its typed confirmation; a failed offer does not stop the others", async () => {
  const { sent, offer } = recorder(["1.0"]);
  const refs = ["1.0", "1.1"].map((release) => ({ gameId: "minecraft", presetId: "old", release }));
  assert.equal(await offerReleases(offer, refs, "identity:owner"), 1);
  assert.deepEqual(sent, [{ gameId: "minecraft", presetId: "old", release: "1.1", confirmation: "minecraft/old@1.1", requestedBy: "identity:owner" }]);
});

function ports(listed: boolean, states: Record<string, ReleaseItemState | null>, offer: RemovedPresetPorts["offer"]): RemovedPresetPorts {
  return {
    presetListed: async () => listed,
    releasesOf: async () => Object.keys(states),
    releaseState: async (_game, _preset, release) => states[release] ?? null,
    offer,
  };
}

test("after a purge, a preset still in the catalog offers nothing", async () => {
  const { sent, offer } = recorder();
  assert.deepEqual(await offerReleasesOfRemovedPreset(ports(true, { "1.0": "live" }, offer), "minecraft", "kept", "identity:owner"), { status: "preset_listed" });
  assert.deepEqual(sent, []);
});

test("after a purge, a removed preset offers only its live releases", async () => {
  const { sent, offer } = recorder();
  const states: Record<string, ReleaseItemState | null> = { "1.0": "live", "1.1": "retired", "1.2": "building", "1.3": null, "1.4": "live" };
  assert.deepEqual(
    await offerReleasesOfRemovedPreset(ports(false, states, offer), "minecraft", "gone", "identity:owner"),
    { status: "offered", releases: 2, offered: 2 },
  );
  assert.deepEqual(sent.map((request) => request.confirmation), ["minecraft/gone@1.0", "minecraft/gone@1.4"]);
});
