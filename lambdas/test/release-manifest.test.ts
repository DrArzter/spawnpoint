import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { manifestSpec, releaseManifestView, serverFilesIn } from "../src/control-plane/release-manifest.ts";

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
