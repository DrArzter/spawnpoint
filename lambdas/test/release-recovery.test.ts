import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { foundRelease, recoverReleases, releaseCandidates, type FoundRelease } from "../src/builder/release-recovery.ts";

// Each case's `expected` is what the jq in aws-preset-catalog-builder.sh
// printed for it, key order included.
const cases: { name: string; catalog: { presets: Record<string, unknown>[] }; found: FoundRelease[]; expected: unknown }[] =
  JSON.parse(readFileSync(new URL("../../server/tests/fixtures/release-recovery/cases.json", import.meta.url), "utf8"));

for (const { name, catalog, found, expected } of cases) {
  test(`release recovery: ${name}`, () => {
    assert.equal(JSON.stringify(recoverReleases(catalog, found)), JSON.stringify(expected));
  });
}

const candidate = { key: "releases/factorio/space/1.0/manifest.json", id: "space", release: "1.0", listed: false };
const v2 = (source: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  schema_version: 2, game: "factorio", preset: "space", release: "1.0", created_at: "2026-01-01T00:00:00Z", source, ...extra,
});

test("a manifest proves its release: a 40-hex commit for Git, a 64-hex digest for a console preset", () => {
  const git = { kind: "github-snapshot", origin: "https://github.com/owner/presets", revision: "c".repeat(40) };
  const panel = { kind: "panel", origin: "panel", revision: "d".repeat(64) };
  assert.deepEqual(foundRelease(candidate, v2(git), "factorio", "minecraft")?.revision, { source_commit: "c".repeat(40) });
  assert.deepEqual(foundRelease(candidate, v2(panel), "factorio", "minecraft")?.revision, { revision: "d".repeat(64) });
  assert.equal(foundRelease(candidate, v2({ ...panel, revision: "d".repeat(40) }), "factorio", "minecraft"), undefined);
  assert.equal(foundRelease(candidate, v2({ ...git, revision: "c".repeat(64) }), "factorio", "minecraft"), undefined);
});

test("a manifest of another game, release or preset, or without created_at, proves nothing", () => {
  const git = { kind: "github-snapshot", origin: "o", revision: "c".repeat(40) };
  for (const manifest of [v2(git, { game: "zomboid" }), v2(git, { release: "1.1" }), v2(git, { preset: "rail" }), v2(git, { created_at: 5 }), null, [1]]) {
    assert.equal(foundRelease(candidate, manifest, "factorio", "minecraft"), undefined);
  }
});

test("release candidates: manifest keys of presets in the catalog, marked when the catalog lists them", () => {
  const catalog = { presets: [{ id: "space", releases: ["1.0"] }] };
  const listing = { Contents: [{ Key: "releases/factorio/space/1.0/manifest.json" }, { Key: "releases/factorio/space/1.1/manifest.json" },
    { Key: "releases/factorio/rail/1.0/manifest.json" }, { Key: "releases/factorio/space/x/manifest.json" }, {}] };
  assert.deepEqual(releaseCandidates(catalog, listing, "factorio"), [
    { key: "releases/factorio/space/1.0/manifest.json", id: "space", release: "1.0", listed: true },
    { key: "releases/factorio/space/1.1/manifest.json", id: "space", release: "1.1", listed: false },
  ]);
  assert.deepEqual(releaseCandidates(catalog, {}, "factorio"), []);
  assert.equal(releaseCandidates(catalog, { Contents: "x" }, "factorio"), undefined);
  assert.equal(releaseCandidates(catalog, undefined, "factorio"), undefined);
});
