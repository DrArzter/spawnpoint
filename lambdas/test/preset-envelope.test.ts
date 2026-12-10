import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { displayNameShape, presetEnvelopeShape, presetGame } from "../src/domain/preset-envelope.ts";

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
