import assert from "node:assert/strict";
import { test } from "node:test";
import { findGameModule } from "../src/control-plane/game-modules.ts";
import { dockerHubVersions, fabricVersions, forgeVersions, listVersions, mojangVersions, VersionQueryError } from "../src/control-plane/game-versions.ts";
import { presetFormOf } from "../src/control-plane/preset-form.ts";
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

const MOJANG = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FORGE = "https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json";

test("Minecraft's schema describes its form: a version, a loader or none, and the loader's version", () => {
  const form = findGameModule("minecraft")?.presetForm;
  assert.deepEqual(form?.fields, [
    { path: "version", label: "Minecraft version", kind: "list", options: [], none: null, dependsOn: [] },
    { path: "loader.type", label: "Loader", kind: "choice", options: [{ value: "fabric", label: "Fabric" }, { value: "forge", label: "Forge" }], none: { label: "Vanilla", omits: "loader" }, dependsOn: [] },
    { path: "loader.version", label: "Loader version", kind: "list", options: [], none: null, dependsOn: ["loader.type", "version"] },
  ]);
  assert.deepEqual(form?.lists.version, { source: { kind: "mojang", url: MOJANG, types: ["release"] } });
  // A runtime that publishes no versions declares them; a mod source names a collection (ADR-0118 section 7).
  assert.deepEqual(findGameModule("zomboid")?.presetForm?.lists.version, { source: { kind: "fixed", versions: ["42"] } });
  assert.equal(findGameModule("valheim")?.presetForm, null);
});

test("a malformed declaration stops the bundle loading", () => {
  const declared = (list: unknown) => ({ required: ["version"], properties: { version: { "x-version-list": list } } });
  assert.throws(() => presetFormOf(declared({ kind: "steam", url: "https://x", types: ["release"] }), "g"), /invalid version list/);
  assert.throws(() => presetFormOf(declared({ kind: "mojang", url: "http://x", types: ["release"] }), "g"), /invalid version list/);
  assert.throws(() => presetFormOf(declared({ kind: "mojang", url: "https://x", types: [] }), "g"), /invalid version list/);
  assert.throws(() => presetFormOf(declared({ by: "x", lists: {} }), "g"), /invalid version list/);
  const choice = (labels: unknown) => ({ properties: { loader: { "x-form": { choice: "type" }, properties: { type: { enum: ["a"], "x-labels": labels } } } } });
  assert.throws(() => presetFormOf(choice({ b: "B" }), "g"), /invalid form/, "a label for a value the enum does not allow");
  assert.equal(presetFormOf({ properties: { version: { type: "string" } } }, "g"), null);
  assert.equal(presetFormOf({ required: ["version", "map"], properties: { version: { "x-version-list": { kind: "mojang", url: "https://x", types: ["release"] } } } }, "g"), null, "a required field the form cannot fill");
});

test("a list picked by another field reads the source that value names, filled with the spec's values", async () => {
  const form = findGameModule("minecraft")!.presetForm!;
  const read: string[] = [];
  const documents = { read: async (url: string) => { read.push(url); return url === FORGE ? forge : fabric; } };
  assert.deepEqual(await listVersions(form.lists["loader.version"]!, { "loader.type": "fabric", version: "1.21.4" }, documents), [{ id: "0.20.1", releasedAt: null }]);
  assert.deepEqual(await listVersions(form.lists["loader.version"]!, { "loader.type": "forge", version: "1.21.4" }, documents), [{ id: "54.1.22", releasedAt: null }, { id: "54.0.0", releasedAt: null }]);
  assert.deepEqual(read, ["https://meta.fabricmc.net/v2/versions/loader/1.21.4", FORGE]);
  await assert.rejects(listVersions(form.lists["loader.version"]!, { "loader.type": "quilt", version: "1.21.4" }, documents), VersionQueryError);
  await assert.rejects(listVersions(form.lists["loader.version"]!, { "loader.type": "fabric" }, documents), VersionQueryError);
  for (const version of ["..", ".", "1.21/../x", "a?b", "x".repeat(65)]) {
    await assert.rejects(listVersions(form.lists["loader.version"]!, { "loader.type": "fabric", version }, documents), VersionQueryError, version);
  }
});

const fabric = [
  { loader: { version: "0.20.1", stable: true } },
  { loader: { version: "0.20.0-beta.1", stable: false } },
];
const forge = { "1.21.3": ["1.21.3-53.0.0"], "1.21.4": ["1.21.4-54.0.0", "1.21.4-54.1.22"] };

test("Fabric gives its stable loaders, Forge its builds of the game version, newest first", () => {
  assert.deepEqual(fabricVersions(fabric), [{ id: "0.20.1", releasedAt: null }]);
  assert.deepEqual(forgeVersions(forge, "1.21.4").map((version) => version.id), ["54.1.22", "54.0.0"]);
  assert.deepEqual(forgeVersions(forge, "1.7.10"), []);
  assert.throws(() => fabricVersions({}), /not a list/);
});

test("Docker Hub gives the tags that name a version, newest version first", () => {
  const tags = { results: [
    { name: "2.1.26-rootless", last_updated: "2026-12-01T15:06:09Z" },
    { name: "latest", last_updated: "2026-12-01T15:03:14Z" },
    { name: "2.0.9", last_updated: "2024-01-01T00:00:00Z" },
    { name: "2.1.26", last_updated: "2026-12-01T15:03:16Z" },
    { name: "2.0.77" },
  ] };
  assert.deepEqual(dockerHubVersions(tags, "^[0-9]+\\.[0-9]+\\.[0-9]+$"), [
    { id: "2.1.26", releasedAt: "2026-12-01T15:03:16Z" },
    { id: "2.0.77", releasedAt: null },
    { id: "2.0.9", releasedAt: "2024-01-01T00:00:00Z" },
  ]);
  assert.throws(() => dockerHubVersions({}, "^x$"), /no results/);
});

test("a Factorio preset is made in the console from its version alone; the builder pins the image", async () => {
  const factorio = findGameModule("factorio");
  assert.ok(factorio?.presetSchema);
  const form = presetFormOf(factorio.presetSchema, "factorio");
  assert.deepEqual(form?.fields.map((field) => [field.path, field.kind]), [["version", "list"]]);
  const versions = await listVersions(form!.lists.version!, {}, { read: async (url) => {
    assert.match(url, /^https:\/\/hub\.docker\.com\/v2\/repositories\/factoriotools\/factorio\/tags/);
    return { results: [{ name: "2.0.77" }, { name: "stable" }] };
  } });
  assert.deepEqual(versions.map((version) => version.id), ["2.0.77"]);
  const runtime = (factorio.presetSchema as { properties: { runtime_image: Record<string, unknown> } }).properties.runtime_image;
  assert.equal(runtime["x-runtime-image"], "docker.io/factoriotools/factorio:{version}");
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
  const ok = await feature.listGameVersions("minecraft", undefined);
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(JSON.parse(ok.body), {
    gameId: "minecraft", field: "version", latest: "1.21.4",
    versions: [{ id: "1.21.4", releasedAt: "2024-12-03T10:12:57+00:00" }, { id: "1.21.3", releasedAt: "2024-10-23T12:28:15+00:00" }],
  });
  assert.deepEqual(JSON.parse((await feature.listGameVersions("zomboid", undefined)).body).versions, [{ id: "42", releasedAt: null }]);
  assert.equal(JSON.parse((await feature.listGameVersions("valheim", undefined)).body).error, "game_has_no_version_list");
  assert.equal(JSON.parse((await feature.listGameVersions("minecraft", { field: "mods.source" })).body).error, "game_has_no_version_list");
  assert.equal((await feature.listGameVersions("quake", undefined)).statusCode, 404);
  assert.equal(JSON.parse((await feature.listGameVersions("minecraft", { field: "loader.version", values: '{"version":"1.21.4"}' })).body).error, "invalid_version_query");
  assert.equal(JSON.parse((await feature.listGameVersions("minecraft", { field: "loader.version", values: "[1]" })).body).error, "invalid_version_query");
  const fabricList = await gameVersionsFeature({ read: async () => fabric }).listGameVersions("minecraft", { field: "loader.version", values: '{"version":"1.21.4","loader.type":"fabric"}' });
  assert.deepEqual(JSON.parse(fabricList.body), { gameId: "minecraft", field: "loader.version", latest: "0.20.1", versions: [{ id: "0.20.1", releasedAt: null }] });
  const down = await gameVersionsFeature({ read: async () => { throw new Error("offline"); } }).listGameVersions("minecraft", undefined);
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
  let fetched = 0;
  const counting = versionDocumentStore(async (url) => { fetched += 1; return url; }, () => 0, 3_600_000, 2);
  for (const url of ["https://a", "https://b", "https://c", "https://a"]) await counting.read(url);
  assert.equal(fetched, 4, "the oldest entry left when a third came");
});
