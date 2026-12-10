import assert from "node:assert/strict";
import { test } from "node:test";

import { deletePreset, type PresetDeletionPorts } from "../src/control-plane/preset-deletion.ts";

const REVISION = "a".repeat(64);
const COMMIT = "b".repeat(40);

function panelPreset(id: string, releases: string[], buildStatus = releases.length > 0 ? "ready" : "unbuilt") {
  return {
    id, display_name: id, profile_digest: "c".repeat(64), releases, latest_release: releases.at(-1) ?? null, build_status: buildStatus,
    source: { kind: "panel", origin: "panel", revision: REVISION, snapshot: { key: `preset-sources/panel/minecraft/${id}/${REVISION}.json`, sha256: REVISION } },
  };
}

function githubPreset(id: string) {
  return {
    id, display_name: id, profile_digest: "d".repeat(64), releases: ["1.0"], latest_release: "1.0", build_status: "ready",
    source: { kind: "github-snapshot", origin: "https://github.com/example/config", revision: COMMIT, snapshot: { key: "config-sources/example.tar.gz", sha256: REVISION } },
  };
}

function fakePorts(presets: unknown[], options: Readonly<{ loseRaces?: number; offerFails?: string }> = {}) {
  let document: unknown = { schema_version: 3, game: "minecraft", presets };
  let version = 1;
  let races = options.loseRaces ?? 0;
  const claims = new Set<string>();
  const offers: string[] = [];
  const ports: PresetDeletionPorts = {
    catalogs: {
      async read() { return { document: structuredClone(document), etag: `"${version}"` }; },
      async write(_gameId, next, etag) {
        if (races > 0) { races -= 1; version += 1; return "lost"; }
        if (etag !== `"${version}"`) return "lost";
        document = next; version += 1;
        return "written";
      },
    },
    async retireClaim(gameId, presetId) { claims.add(`${gameId}/${presetId}`); },
    async claimRetired(gameId, presetId) { return claims.has(`${gameId}/${presetId}`); },
    async offer(request) {
      if (request.release === options.offerFails) throw new Error("queue down");
      offers.push(`${request.confirmation} ${request.requestedBy}`);
    },
  };
  return { ports, offers, claims, ids: () => (document as { presets: { id: string }[] }).presets.map((preset) => preset.id) };
}

const request = (presetId: string, confirmation: unknown = presetId) => ({ gameId: "minecraft", presetId, confirmation, requestedBy: "identity:owner" });

test("a console preset leaves the catalog, its id stays claimed and each release is offered to retirement", async () => {
  const fake = fakePorts([panelPreset("vanilla", ["1.0", "1.1"]), githubPreset("main")]);
  assert.deepEqual(await deletePreset(fake.ports, request("vanilla")), { status: "deleted", releases: 2, offered: 2 });
  assert.deepEqual(fake.ids(), ["main"]);
  assert.ok(fake.claims.has("minecraft/vanilla"));
  assert.deepEqual(fake.offers, ["minecraft/vanilla@1.0 identity:owner", "minecraft/vanilla@1.1 identity:owner"]);
  // A repeat finds it gone and says so.
  assert.deepEqual(await deletePreset(fake.ports, request("vanilla")), { status: "already_deleted" });
});

test("a preset from a repository, a building preset and a wrong confirmation are refused", async () => {
  const fake = fakePorts([panelPreset("busy", ["1.0"], "building"), githubPreset("main")]);
  assert.deepEqual(await deletePreset(fake.ports, request("main")), { status: "refused", error: "preset_in_repository" });
  assert.deepEqual(await deletePreset(fake.ports, request("busy")), { status: "refused", error: "preset_building" });
  assert.deepEqual(await deletePreset(fake.ports, request("busy", "other")), { status: "refused", error: "invalid_delete_confirmation" });
  assert.deepEqual(await deletePreset(fake.ports, request("Bad Id")), { status: "refused", error: "invalid_preset_reference" });
  assert.deepEqual(await deletePreset(fake.ports, request("never-made")), { status: "refused", error: "unknown_preset" });
  assert.deepEqual(fake.ids(), ["busy", "main"]);
  assert.equal(fake.claims.size, 0);
});

test("a lost catalog race reads again, and too many end the request", async () => {
  const retried = fakePorts([panelPreset("vanilla", [])], { loseRaces: 2 });
  assert.deepEqual(await deletePreset(retried.ports, request("vanilla")), { status: "deleted", releases: 0, offered: 0 });
  const lost = fakePorts([panelPreset("vanilla", [])], { loseRaces: 9 });
  assert.deepEqual(await deletePreset(lost.ports, request("vanilla")), { status: "refused", error: "catalog_changed" });
  assert.deepEqual(lost.ids(), ["vanilla"]);
});

test("an offer that fails leaves its release held, and the deletion still ends", async () => {
  const fake = fakePorts([panelPreset("vanilla", ["1.0", "1.1"])], { offerFails: "1.0" });
  assert.deepEqual(await deletePreset(fake.ports, request("vanilla")), { status: "deleted", releases: 2, offered: 1 });
  assert.deepEqual(fake.offers, ["minecraft/vanilla@1.1 identity:owner"]);
});
