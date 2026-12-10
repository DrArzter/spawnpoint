import assert from "node:assert/strict";
import { test } from "node:test";
import { findGameModule } from "../src/control-plane/game-modules.ts";
import { mojangVersions, versionListOf } from "../src/control-plane/game-versions.ts";
import { versionDocumentStore } from "../src/control-plane/version-document-store.ts";
import { gameVersionsFeature } from "../src/handlers/api/game-versions.ts";

const manifest = {
  latest: { release: "1.21.4", snapshot: "25w02a" },
  versions: [
    { id: "25w02a", type: "snapshot", releaseTime: "2025-01-08T12:00:00+00:00" },
    { id: "1.21.4", type: "release", releaseTime: "2024-12-03T10:12:57+00:00" },
    { id: "1.21.3", type: "release", releaseTime: "2024-10-23T12:28:15+00:00" },
    { id: "b1.7.3", type: "old_beta", releaseTime: "2011-07-07T22:00:00+00:00" },
  ],
};

test("Minecraft declares Mojang's releases; a game without a list declares none", () => {
  assert.deepEqual(findGameModule("minecraft")?.versionList, {
    kind: "mojang", url: "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json", types: ["release"],
  });
  assert.equal(findGameModule("factorio")?.versionList, null);
  assert.equal(findGameModule("valheim")?.versionList, null);
});

test("a malformed declaration stops the bundle loading", () => {
  const declared = (list: unknown) => ({ properties: { version: { "x-version-list": list } } });
  assert.throws(() => versionListOf(declared({ kind: "steam", url: "https://x", types: ["release"] }), "g"), /invalid version list/);
  assert.throws(() => versionListOf(declared({ kind: "mojang", url: "http://x", types: ["release"] }), "g"), /invalid version list/);
  assert.throws(() => versionListOf(declared({ kind: "mojang", url: "https://x", types: [] }), "g"), /invalid version list/);
  assert.equal(versionListOf({ properties: { version: { type: "string" } } }, "g"), null);
});

test("Mojang's manifest gives the declared types, newest first", () => {
  assert.deepEqual(mojangVersions(manifest, ["release"]), [
    { id: "1.21.4", releasedAt: "2024-12-03T10:12:57+00:00" },
    { id: "1.21.3", releasedAt: "2024-10-23T12:28:15+00:00" },
  ]);
  assert.throws(() => mojangVersions({}, ["release"]), /no versions/);
});

test("the route answers the list, a game without one, and an unavailable list", async () => {
  const feature = gameVersionsFeature({ read: async () => manifest });
  const ok = await feature.listGameVersions("minecraft");
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(JSON.parse(ok.body), {
    gameId: "minecraft", latest: "1.21.4",
    versions: [{ id: "1.21.4", releasedAt: "2024-12-03T10:12:57+00:00" }, { id: "1.21.3", releasedAt: "2024-10-23T12:28:15+00:00" }],
  });
  assert.equal(JSON.parse((await feature.listGameVersions("factorio")).body).error, "game_has_no_version_list");
  assert.equal((await feature.listGameVersions("quake")).statusCode, 404);
  const down = await gameVersionsFeature({ read: async () => { throw new Error("offline"); } }).listGameVersions("minecraft");
  assert.equal(down.statusCode, 502);
  assert.equal(JSON.parse(down.body).error, "version_list_unavailable");
});

test("the store keeps a list for an hour and serves the last good copy when a read fails", async () => {
  let clock = 0;
  let reads = 0;
  let failing = false;
  const store = versionDocumentStore(async () => {
    reads += 1;
    if (failing) throw new Error("offline");
    return { read: reads };
  }, () => clock);
  assert.deepEqual(await store.read("https://x"), { read: 1 });
  clock = 3_599_999;
  assert.deepEqual(await store.read("https://x"), { read: 1 });
  clock = 3_600_000;
  assert.deepEqual(await store.read("https://x"), { read: 2 });
  failing = true;
  clock = 7_200_000;
  assert.deepEqual(await store.read("https://x"), { read: 2 });
  await assert.rejects(store.read("https://y"), /offline/);
});
