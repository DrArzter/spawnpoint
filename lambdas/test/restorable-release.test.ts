import assert from "node:assert/strict";
import test from "node:test";

import { restorableRelease } from "../src/handlers/api/worlds.ts";

const current = "gen-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const previous = "gen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const record = {
  worldId: "rostik",
  gameId: "minecraft",
  displayName: "Rostik",
  status: "active",
  placement: "configured",
  connectivity: "zerotier",
  preset: { id: "industrial", source: { kind: "github-snapshot" as const, repository: "https://github.com/x/y", commit: "a".repeat(40) }, profileDigest: "b".repeat(64) },
  currentGeneration: { id: current, release: "1.3", createdAt: "2026-09-14T00:00:00Z", source: { kind: "preset" } },
  previousGenerations: [
    { id: previous, release: "1.2", createdAt: "2026-09-01T00:00:00Z", closedAt: "2026-09-14T00:00:00Z", source: { kind: "preset" } },
  ],
} as Parameters<typeof restorableRelease>[0];

const key = (generationId: string) => `worlds/rostik/archives/rostik-${generationId}-20260914T173200Z-${"c".repeat(64)}.tar.zst`;

test("a backup restores when the release its generation ran is still published", async () => {
  const asked: string[] = [];
  const verdict = await restorableRelease(record, key(previous), async (game, preset, version) => {
    asked.push(`${game}/${preset}/${version}`);
    return { release: version };
  });
  assert.equal(verdict, "ok");
  // The release comes from the generation the backup was taken from, not from
  // whatever the world runs today.
  assert.deepEqual(asked, ["minecraft/industrial/1.2"]);
});

test("a backup whose release is gone is refused before the generation is written", async () => {
  const verdict = await restorableRelease(record, key(previous), async () => null);
  assert.equal(verdict, "release_missing");
});

test("a key naming a generation this world never had is refused", async () => {
  const verdict = await restorableRelease(record, key("gen-" + "d".repeat(32)), async () => ({}));
  assert.equal(verdict, "unknown_generation");
});

test("a key with no generation in it is refused", async () => {
  const verdict = await restorableRelease(record, "worlds/rostik/archives/legacy.tar.zst", async () => ({}));
  assert.equal(verdict, "unknown_generation");
});

test("a deployment with no manifest source does not block restores", async () => {
  assert.equal(await restorableRelease(record, key(current), undefined), "ok");
});

test("after a promotion a backup is checked against the release it ran, not its wipe's origin", async () => {
  const asked: string[] = [];
  const verdict = await restorableRelease(record, key(previous), async (game, preset, version) => {
    asked.push(`${game}/${preset}/${version}`);
    return { release: version };
  }, {
    readArchiveMetadata: async () => ({ release: "1.5", releaseSource: "active", storedAt: "2026-09-10T00:00:00Z" }),
    readReleaseState: async () => null,
  });
  assert.equal(verdict, "ok");
  assert.deepEqual(asked, ["minecraft/industrial/1.5"]);
});

test("a backup whose archive is gone is refused", async () => {
  const verdict = await restorableRelease(record, key(previous), async () => ({}), {
    readArchiveMetadata: async () => null,
    readReleaseState: async () => null,
  });
  assert.equal(verdict, "unknown_backup");
});
