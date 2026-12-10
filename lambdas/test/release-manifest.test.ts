import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { manifestEntries } from "../src/builder/object-writer.ts";
import * as reader from "../src/control-plane/release-manifest.ts";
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

// What view.jq gives on the host, built from the TypeScript readers.
const view = (manifest: unknown) => ({
  ...releaseManifestView(manifest, "minecraft"),
  server_files_in: { mods: serverFilesIn(manifest, "mods"), overrides: serverFilesIn(manifest, "overrides") },
  gate: manifestGate(manifest, "minecraft"),
});

for (const name of manifests) {
  test(`the reader gives the host's view: ${name}`, () => {
    assert.deepEqual(view(fixture(name)), fixture(name.replace(/\.json$/, ".view.json")));
  });
}

// Each reader in both languages: the jq definition and its TypeScript twin.
// Readers only one language has are listed apart, so a new twin cannot skip the fixtures.
const TWINS: Readonly<Record<string, (...args: never[]) => unknown>> = {
  manifest_game: reader.manifestGame,
  manifest_preset: reader.manifestPreset,
  manifest_source: reader.manifestSource,
  server_files: reader.serverFiles,
  server_files_in: reader.serverFilesIn,
  world_data_paths: reader.worldDataPaths,
  client_files: reader.clientFiles,
  manifest_spec: reader.manifestSpec,
  manifest_gate: reader.manifestGate,
};
const TYPESCRIPT_ONLY = new Set<unknown>([reader.releaseManifestView, reader.manifestClientPack]);

test("every reader with a twin in both languages runs on every fixture", () => {
  const jq = readFileSync(new URL("../../server/scripts/release-manifest.jq", import.meta.url), "utf8");
  const viewJq = readFileSync(new URL("view.jq", fixtures), "utf8");
  const defined = new Set([...jq.matchAll(/^def ([a-z_0-9]+)/gm)].map((match) => match[1]));
  for (const [name, twin] of Object.entries(TWINS)) {
    assert.ok(defined.has(name), `${name} is not a definition of release-manifest.jq`);
    assert.match(viewJq, new RegExp(`\\b${name}\\b`), `view.jq does not run ${name}`);
    assert.equal(typeof twin, "function", name);
  }
  const twins = new Set<unknown>(Object.values(TWINS));
  for (const [name, value] of Object.entries(reader)) {
    if (typeof value !== "function") continue;
    assert.ok(twins.has(value) || TYPESCRIPT_ONLY.has(value), `${name} has no jq twin listed here: add it to TWINS and view.jq, or to TYPESCRIPT_ONLY`);
  }
});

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
