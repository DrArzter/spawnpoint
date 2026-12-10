import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { schemaErrors } from "../src/domain/json-schema.ts";
import { displayNameShape, presetEnvelopeShape, presetGame, presetShape, presetSpec, type GameRelease } from "../src/domain/preset-reader.ts";

// `valid` and `game` are what preset.jq's preset_envelope_shape (with the
// catalog's display name rule) and preset_game gave for each case.
const cases: { name: string; directory: string; profile: unknown; valid: boolean; game: unknown }[] =
  JSON.parse(readFileSync(new URL("../../server/tests/fixtures/preset-envelope/cases.json", import.meta.url), "utf8"));

for (const { name, directory, profile, valid, game } of cases) {
  test(`preset envelope: ${name}`, () => {
    const display = (profile as { display_name?: unknown } | null)?.display_name;
    assert.equal(presetEnvelopeShape(profile, "minecraft", directory) && displayNameShape(display), valid);
    assert.equal(presetGame(profile, "minecraft") ?? null, game);
  });
}

// Schema 1's rules and the spec reader: `valid` and `spec` are what preset.jq's
// preset_envelope_shape, preset_v1_shape and preset_spec gave for each file.
// preset_spec stopped with an error on some invalid files; a builder never
// reads the spec of an invalid file, so those cases check `valid` only.
const readerCases: { name: string; game: string; directory: string; profile: Record<string, unknown>; valid: boolean; spec: unknown }[] =
  JSON.parse(readFileSync(new URL("../../server/tests/fixtures/preset/reader-cases.json", import.meta.url), "utf8"));
const releases = new Map<string, GameRelease>();
const releaseOf = (game: string) => {
  if (!releases.has(game)) {
    releases.set(game, JSON.parse(readFileSync(new URL(`../../server/games/${game}/game.json`, import.meta.url), "utf8")).release);
  }
  return releases.get(game) as GameRelease;
};

for (const { name, game, directory, profile, valid, spec } of readerCases) {
  test(`preset reader: ${name}`, () => {
    assert.equal(presetShape(profile, "minecraft", directory, releaseOf(game)), valid, "valid");
    if (spec !== "jq error") assert.equal(JSON.stringify(presetSpec(profile, releaseOf(game))), JSON.stringify(spec), "spec");
  });
}

test("each schema 1 fixture reads as its schema 2 twin", () => {
  const fixtures = new URL("../../server/tests/fixtures/preset/", import.meta.url);
  for (const name of ["factorio", "minecraft-forge", "minecraft-modpack", "minecraft-vanilla", "zomboid"]) {
    const read = (schema: string) => JSON.parse(readFileSync(new URL(`${name}-${schema}.json`, fixtures), "utf8"));
    const v1 = read("v1");
    const v2 = read("v2");
    const release = releaseOf(String(presetGame(v2, "minecraft")));
    assert.deepEqual(presetSpec(v1, release), presetSpec(v2, release), name);
    assert.equal(presetGame(v1, "minecraft"), presetGame(v2, "minecraft"), name);
  }
});

// Each fixture fits its game's preset.schema.json, and each edit below breaks it.
const presetFixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../server/tests/fixtures/preset/${name}.json`, import.meta.url), "utf8"));
const schemaOf = (game: string) => JSON.parse(readFileSync(new URL(`../../server/games/${game}/preset.schema.json`, import.meta.url), "utf8"));
const specErrors = (preset: Record<string, unknown>) => {
  const game = String(presetGame(preset, "minecraft"));
  return schemaErrors(presetSpec(preset, releaseOf(game)), schemaOf(game), "spec");
};

test("every preset fixture's spec fits its game's schema", () => {
  for (const name of ["factorio", "minecraft-forge", "minecraft-modpack", "minecraft-vanilla", "zomboid"]) {
    for (const schema of ["v1", "v2"]) assert.deepEqual(specErrors(presetFixture(`${name}-${schema}`)), [], `${name}-${schema}`);
  }
});

type Spec = Record<string, unknown> & { mods?: Record<string, unknown> };
const refusals: [string, string, (spec: Spec) => void][] = [
  ["no version", "minecraft-vanilla-v2", (spec) => { delete spec.version; }],
  ["vanilla loader", "minecraft-vanilla-v2", (spec) => { spec.loader = { type: "vanilla", version: "1.21.4" }; }],
  ["unversioned loader", "minecraft-forge-v2", (spec) => { spec.loader = { type: "forge" }; }],
  ["unknown spec field", "minecraft-forge-v2", (spec) => { spec.minecraft_version = "1.20.1"; }],
  ["side lists on a modpack", "minecraft-forge-v2", (spec) => { if (spec.mods) spec.mods.resolver = "curseforge-modpack"; }],
  ["addons without a modpack", "minecraft-modpack-v2", (spec) => { delete spec.mods?.resolver; }],
  ["addons without a loader", "minecraft-modpack-v2", (spec) => { delete spec.loader; }],
  ["factorio loader", "factorio-v2", (spec) => { spec.loader = { type: "factorio", version: "2.0.77" }; }],
  ["factorio mutable runtime", "factorio-v2", (spec) => { spec.runtime_image = "factorio:latest"; }],
  ["zomboid mods", "zomboid-v2", (spec) => { spec.mods = { source: "extras/workshop.txt" }; }],
];
test("a Factorio spec may leave out its image: the builder pins the one its schema names for the version", () => {
  const preset = structuredClone(presetFixture("factorio-v2"));
  delete (preset.spec as Spec).runtime_image;
  assert.deepEqual(specErrors(preset), []);
});

for (const [name, fixture, edit] of refusals) {
  test(`the game's schema refuses: ${name}`, () => {
    const preset = structuredClone(presetFixture(fixture));
    edit(preset.spec as Spec);
    assert.notDeepEqual(specErrors(preset), []);
  });
}
