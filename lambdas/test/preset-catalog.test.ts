import assert from "node:assert/strict";
import test from "node:test";

import { parsePresetCatalog } from "../src/control-plane/preset-catalog.ts";
import { catalogWithPresets, gameCatalog } from "../src/control-plane/catalog.ts";
import { newWorldRecord } from "../src/control-plane/world-registry.ts";

const document = {
  schema_version: 2,
  game: "factorio",
  source: {
    repository: "https://github.com/DrArzter/my-docker-factorio-server-config",
    commit: "e0dd90cbbf721ab94f5dca403e2ca16599b8b28f",
  },
  presets: [{
    id: "factorio-vanilla",
    display_name: "Factorio vanilla 2.0",
    profile_digest: "1".repeat(64),
    build_status: "ready",
    releases: ["1.0"],
    latest_release: "1.0",
  }],
};

test("parses a versioned per-game preset catalog", () => {
  assert.deepEqual(parsePresetCatalog(document, "factorio"), [{
    id: "factorio-vanilla",
    displayName: "Factorio vanilla 2.0",
    gameId: "factorio",
    source: { kind: "github-snapshot" as const, repository: document.source.repository, commit: document.source.commit },
    profileDigest: "1".repeat(64),
    releases: ["1.0"],
    buildStatus: "ready",
    latestRelease: "1.0",
    olderReleases: [],
  }]);
});

// ADR-0116 section 3: schema 3 moves the source onto each preset; the reader gives the same presets.
test("a schema 3 catalog reads like its schema 2 twin", () => {
  const repository = document.source.repository;
  const commit = document.source.commit;
  const source = { kind: "github-snapshot", origin: repository, revision: commit, snapshot: { key: `config-sources/DrArzter/my-docker-factorio-server-config/${commit}.tar.gz`, sha256: "2".repeat(64) } };
  const v3 = { schema_version: 3, game: "factorio", presets: document.presets.map((preset) => ({ ...preset, source })) };
  assert.deepEqual(parsePresetCatalog(v3, "factorio"), parsePresetCatalog(document, "factorio"));
  const refused = [
    { ...v3, source: document.source },
    { ...v3, presets: document.presets },
    { ...v3, presets: [{ ...v3.presets[0], source: { ...source, kind: "panel" } }] },
    { ...v3, presets: [{ ...v3.presets[0], source: { ...source, origin: "https://example.com/repo" } }] },
    { ...v3, presets: [{ ...v3.presets[0], source: { ...source, revision: "main" } }] },
    { ...v3, presets: [{ ...v3.presets[0], source: { ...source, snapshot: { key: source.snapshot.key } } }] },
  ];
  for (const catalog of refused) assert.equal(parsePresetCatalog(catalog, "factorio"), null);
});

// A console preset (ADR-0116 section 4): its revision is its digest, and its
// file sits under the one key its game, id and digest name.
test("a schema 3 catalog reads a console preset", () => {
  const revision = "3".repeat(64);
  const source = { kind: "panel", origin: "panel", revision, snapshot: { key: `preset-sources/panel/factorio/factorio-vanilla/${revision}.json`, sha256: "4".repeat(64) } };
  const entry = { ...document.presets[0], source, built_from: { "1.0": { profile_digest: "1".repeat(64), revision } } };
  const catalog = { schema_version: 3, game: "factorio", presets: [entry] };
  assert.deepEqual(parsePresetCatalog(catalog, "factorio")?.[0]?.source, { kind: "panel", revision });
  for (const wrong of [
    { ...source, origin: "github" },
    { ...source, revision: "main" },
    { ...source, snapshot: { ...source.snapshot, key: `preset-sources/panel/factorio/other/${revision}.json` } },
    { ...source, snapshot: { ...source.snapshot, key: `preset-sources/panel/minecraft/factorio-vanilla/${revision}.json` } },
  ]) assert.equal(parsePresetCatalog({ ...catalog, presets: [{ ...entry, source: wrong }] }, "factorio"), null);
  assert.equal(parsePresetCatalog({ ...catalog, presets: [{ ...entry, built_from: { "1.0": { profile_digest: "1".repeat(64) } } }] }, "factorio"), null);
  assert.equal(parsePresetCatalog({ ...catalog, presets: [{ ...entry, built_from: { "1.0": { profile_digest: "1".repeat(64), revision, source_commit: "a".repeat(40) } } }] }, "factorio"), null);
});

// ADR-0054: a heavy preset names what its sessions need; a broken one is not read at all.
test("a preset's own footprint is read, and a malformed one makes the catalog unreadable, as any broken preset does", () => {
  const withFootprint = (footprint: unknown) => ({ ...document, presets: [{ ...document.presets[0], footprint }] });
  assert.deepEqual(parsePresetCatalog(withFootprint({ memory_mib: 14336, cores: 2 }), "factorio")?.[0]?.footprint, { memoryMiB: 14336, cores: 2 });
  assert.equal("footprint" in (parsePresetCatalog(document, "factorio")?.[0] ?? {}), false, "absent: the game's");
  for (const broken of [{ memory_mib: 0, cores: 1 }, { memory_mib: 1.5, cores: 1 }, { memory_mib: 4096 }, { memory_mib: 4096, cores: 1, disk: 1 }, "big"]) {
    assert.equal(parsePresetCatalog(withFootprint(broken), "factorio"), null, JSON.stringify(broken));
  }
});

test("uses each profile revision rather than the repository catalog revision", () => {
  const commit = "a".repeat(40);
  const preset = { ...document.presets[0], source_commit: commit };
  assert.deepEqual(parsePresetCatalog({ ...document, presets: [preset] }, "factorio")?.[0]?.source, { kind: "github-snapshot", repository: document.source.repository, commit });
  for (const source_commit of [null, "main", "", 123]) {
    assert.equal(parsePresetCatalog({ ...document, presets: [{ ...preset, source_commit }] }, "factorio"), null);
  }
});

test("a ready preset remains reusable after several worlds are materialized", () => {
  const preset = parsePresetCatalog({
    ...document,
    presets: [{ id: "space-age", display_name: "Space Age", profile_digest: "2".repeat(64), build_status: "ready", releases: ["2.0"], latest_release: "2.0" }],
  }, "factorio")![0]!;
  const empty = catalogWithPresets([preset], gameCatalog).find((game) => game.id === "factorio")!;
  assert.deepEqual(empty.worlds, []);
  assert.equal(empty.presets?.[0]?.id, "space-age");

  const first = newWorldRecord(preset, { worldId: "factorio-rostik-a1b2c3d4", displayName: "Rostik", release: "2.0" }, "12345678-1234-1234-1234-1234567890ab", "2026-09-07T18:00:00.000Z");
  const second = newWorldRecord(preset, { worldId: "factorio-gosha-b1c2d3e4", displayName: "Gosha", release: "2.0" }, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "2026-09-07T19:00:00.000Z");
  const materialized = catalogWithPresets([preset], gameCatalog, [first, second]).find((game) => game.id === "factorio")!;
  assert.deepEqual(materialized.worlds.map((world) => world.displayName), ["Rostik", "Gosha"]);
  assert.ok(materialized.worlds.every((world) => world.sessionControl === "v1"));
  assert.equal(materialized.presets?.length, 1, "creating worlds never consumes the preset");

  const archived = { ...first, status: "archived" as const };
  const afterArchive = catalogWithPresets([preset], gameCatalog, [archived])
    .find((game) => game.id === "factorio")!.worlds;
  const archivedWorld = afterArchive.find((world) => world.profileId === preset.id)!;
  assert.equal(archivedWorld.materialization, "archived");
  assert.equal(archivedWorld.sessionControl, null);
  assert.equal(afterArchive.filter((world) => world.profileId === preset.id).length, 1);
});

test("rejects a catalog for another game, duplicate ids, and ready presets without releases", () => {
  assert.equal(parsePresetCatalog(document, "minecraft"), null);
  assert.equal(parsePresetCatalog({ ...document, presets: [document.presets[0], document.presets[0]] }, "factorio"), null);
  assert.equal(parsePresetCatalog({ ...document, presets: [{ ...document.presets[0], latest_release: null }] }, "factorio"), null);
  assert.equal(parsePresetCatalog({ ...document, presets: [{ ...document.presets[0], releases: [] }] }, "factorio"), null);
  assert.equal(parsePresetCatalog({ ...document, presets: [{ ...document.presets[0], releases: ["1.0", "1.0"] }] }, "factorio"), null);
});

test("exposes preset build readiness without projecting presets into worlds", () => {
  const parsed = parsePresetCatalog({
    ...document,
    presets: [
      document.presets[0],
      { id: "space-age", display_name: "Space Age", profile_digest: "2".repeat(64), build_status: "unbuilt", releases: [], latest_release: null },
    ],
  }, "factorio")!;
  const catalog = catalogWithPresets(parsed, gameCatalog);
  const factorio = catalog.find((game) => game.id === "factorio")!;
  assert.deepEqual(factorio.worlds, []);
  assert.deepEqual(factorio.presets?.map((preset) => [preset.id, preset.buildStatus, preset.latestRelease]), [
    ["factorio-vanilla", "ready", "1.0"],
    ["space-age", "unbuilt", null],
  ]);
});
