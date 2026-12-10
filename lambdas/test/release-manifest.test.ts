import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { manifestEntries } from "../src/builder/object-writer.ts";
import { manifestClientPack, manifestGate, manifestSpec, releaseManifestView, serverFilesIn } from "../src/control-plane/release-manifest.ts";
import { namedDigests } from "../src/control-plane/release-reconciler.ts";

// The host reader is held to the same files (server/tests/release-manifest-reader-test.sh).
const fixtures = new URL("../../server/tests/fixtures/release-manifest/", import.meta.url);
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(name, fixtures), "utf8"));
const manifests = readdirSync(fixtures).filter((name) => /-v\d\.json$/.test(name));

test("there is a fixture of each schema", () => {
  assert.ok(manifests.some((name) => name.endsWith("-v1.json")));
  assert.ok(manifests.some((name) => name.endsWith("-v2.json")));
});

for (const name of manifests) {
  test(`the reader gives the host's view: ${name}`, () => {
    assert.deepEqual(releaseManifestView(fixture(name), "minecraft"), fixture(name.replace(/\.json$/, ".view.json")));
  });
}

test("a placeholder loader is not a loader", () => {
  assert.equal("loader" in manifestSpec(fixture("factorio-v1.json")), false);
  assert.equal("loader" in manifestSpec(fixture("zomboid-v1.json")), false);
});

test("the files of one root carry their name below it", () => {
  assert.deepEqual(serverFilesIn(fixture("minecraft-v1.json"), "mods").map((file) => file.name), ["ae2-1.0.jar", "jei-15.1.jar"]);
});

// Each schema 2 fixture has a schema 1 twin with the same files and spec.
const twins = [["minecraft-v1.json", "minecraft-modpack-v2.json"], ["factorio-v1.json", "factorio-v2.json"], ["mod-set-v1.json", "mod-set-v2.json"], ["zomboid-v1.json", "zomboid-v2.json"]] as const;

for (const [old, next] of twins) {
  test(`a schema 2 release passes the gate of its schema 1 twin: ${old}`, () => {
    assert.deepEqual(manifestGate(fixture(next), "minecraft"), manifestGate(fixture(old), "minecraft"));
  });

  test(`a schema 2 release writes the objects of its schema 1 twin: ${old}`, () => {
    const objects = (name: string) => manifestEntries(fixture(name) as never, "/payload").map(({ sha256, bytes, path, sources }) => ({ sha256, bytes, path, sources: [...sources].sort() }));
    assert.deepEqual(objects(next), objects(old));
  });
}

test("a modpack's client pack reads the same in both schemas", () => {
  assert.deepEqual(manifestClientPack(fixture("minecraft-modpack-v2.json")), manifestClientPack(fixture("minecraft-v1.json")));
  assert.equal(manifestClientPack(fixture("mod-set-v2.json"))?.bytes, 50);
  assert.equal(manifestClientPack(fixture("factorio-v2.json")), null);
});

test("retirement names every file of a schema 2 release", () => {
  const manifest = fixture("minecraft-modpack-v2.json") as { server: { files: { sha256: string }[] }; client: { files: { sha256: string }[] } };
  const named = new Set(namedDigests(manifest).map((item) => item.sha256));
  for (const file of [...manifest.server.files, ...manifest.client.files]) assert.ok(named.has(file.sha256), file.sha256);
});
