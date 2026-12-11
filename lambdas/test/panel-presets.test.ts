import assert from "node:assert/strict";

import { InvalidBodyError } from "../src/handlers/api/http.ts";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Identity } from "../src/access/domain.ts";
import { catalogBuildSource } from "../src/control-plane/aws-release-builds.ts";
import { findGameModule, type GameModule } from "../src/control-plane/game-modules.ts";
import { panelPreset, panelPublishInput, type PanelPreset } from "../src/control-plane/panel-presets.ts";
import type { PanelPresetPorts } from "../src/control-plane/s3-panel-presets.ts";
import { schemaErrors } from "../src/domain/json-schema.ts";
import { presetsFeature } from "../src/handlers/api/presets.ts";

const minecraft = findGameModule("minecraft") as GameModule;
const identity = { id: "i-1", displayName: "Ada", roleId: "operator", directGrants: [] } as unknown as Identity;
const mojang = { versions: [{ id: "1.21.4", type: "release", releaseTime: "2024-12-03T10:12:57+00:00" }] };
const fixture = async (name: string) =>
  JSON.parse(await readFile(new URL(`../../server/tests/fixtures/preset/${name}.json`, import.meta.url), "utf8"));

test("the API's schema check passes the presets the builder passes", async () => {
  for (const name of ["minecraft-vanilla-v2", "minecraft-forge-v2", "minecraft-modpack-v2", "factorio-v2", "zomboid-v2"]) {
    const preset = await fixture(name);
    const schema = findGameModule(preset.game)?.presetSchema;
    assert.ok(schema, `${preset.game} has a preset schema`);
    assert.deepEqual(schemaErrors(preset.spec, schema, "spec"), [], name);
  }
});

test("the schema check names each problem as the jq check does", () => {
  const schema = {
    type: "object", required: ["version"], additionalProperties: false,
    properties: { version: { type: "string", pattern: "^1\\." }, cores: { type: "integer", minimum: 1 }, tags: { type: "array", uniqueItems: true } },
  };
  assert.deepEqual(schemaErrors({ cores: 0.5, extra: 1, tags: ["a", "a"] }, schema, "spec"), [
    "spec.version: required", "spec.cores: must be integer", "spec.cores: below 1", "spec.tags: items repeat", "spec.extra: not allowed",
  ]);
  assert.deepEqual(schemaErrors({ version: "2.0" }, schema, "spec"), ["spec.version: does not match ^1\\."]);
  assert.deepEqual(schemaErrors({}, { madeUp: true }, "spec"), ["spec: unsupported schema keyword madeUp"]);
  assert.deepEqual(schemaErrors({}, { "x-version-list": {}, title: "t" }, "spec"), []);
});

test("a console preset is one file, named by its game, id and digest", () => {
  const result = panelPreset(minecraft, { id: "vanilla-1214", displayName: "Vanilla 1.21.4", spec: { version: "1.21.4" } });
  assert.ok("preset" in result);
  const { preset } = result;
  const digest = createHash("sha256").update(preset.bytes).digest("hex");
  assert.equal(preset.digest, digest);
  assert.equal(preset.key, `preset-sources/panel/minecraft/vanilla-1214/${digest}.json`);
  assert.deepEqual(JSON.parse(preset.bytes), {
    schema_version: 2, game: "minecraft", id: "vanilla-1214", display_name: "Vanilla 1.21.4", spec: { version: "1.21.4" },
  });
  assert.deepEqual(panelPublishInput(preset), {
    configSourceKind: "panel", configRepositoryUrl: "panel", configCommit: digest, configSourceKey: preset.key, configSourceSha256: digest,
  });
  // A release of it is built from the same source.
  const catalog = { schema_version: 3, game: "minecraft", presets: [{
    id: "vanilla-1214", display_name: "Vanilla 1.21.4", profile_digest: digest, build_status: "unbuilt", releases: [], latest_release: null, source: {
    kind: "panel", origin: "panel", revision: digest, snapshot: { key: preset.key, sha256: digest },
  } }] };
  assert.deepEqual(catalogBuildSource(catalog, "minecraft", "vanilla-1214"), panelPublishInput(preset));
  const moved = structuredClone(catalog);
  moved.presets[0]!.source.snapshot.key = `preset-sources/panel/minecraft/other/${digest}.json`;
  assert.equal(catalogBuildSource(moved, "minecraft", "vanilla-1214"), null);
});

test("a console preset is refused with every problem it has", () => {
  const result = panelPreset(minecraft, { id: "Bad Id", displayName: "", spec: { loader: { type: "forge" } }, icon: "x" });
  assert.ok("errors" in result);
  assert.ok(result.errors.includes("icon: not allowed"));
  assert.ok(result.errors.some((error) => error.startsWith("id: ")));
  assert.ok(result.errors.some((error) => error.startsWith("displayName: ")));
  assert.ok(result.errors.includes("spec.version: required"));
});

function ports(ids: readonly string[] = []) {
  const written: PanelPreset[] = [];
  const published: PanelPreset[] = [];
  const claims = new Map<string, string>();
  const store: PanelPresetPorts = {
    presetIds: async () => ids,
    claim: async (preset) => {
      const held = claims.get(preset.id) ?? preset.digest;
      claims.set(preset.id, held);
      return held === preset.digest;
    },
    write: async (preset) => { written.push(preset); },
    publish: async (preset) => { published.push(preset); },
  };
  return { store, written, published };
}

const documents = { read: async () => mojang };
const body = (value: unknown) => JSON.stringify(value);

test("creating a preset stores it once and publishes it", async () => {
  const { store, written, published } = ports(["main"]);
  const feature = presetsFeature(store, documents);
  const response = await feature.createPreset(identity, "minecraft", body({ id: "vanilla", displayName: "Vanilla", spec: { version: "1.21.4" } }));
  assert.equal(response.statusCode, 202);
  assert.equal(written.length, 1);
  assert.deepEqual(published, written);
  assert.deepEqual(JSON.parse(response.body), { gameId: "minecraft", presetId: "vanilla", revision: written[0]!.digest });
});

test("creating a preset refuses a taken id, an unlisted version and a bad body", async () => {
  const feature = presetsFeature(ports(["vanilla"]).store, documents);
  const spec = { version: "1.21.4" };
  assert.equal((await feature.createPreset(identity, "minecraft", body({ id: "vanilla", displayName: "V", spec }))).statusCode, 409);
  const unlisted = await feature.createPreset(identity, "minecraft", body({ id: "new", displayName: "V", spec: { version: "1.99" } }));
  assert.equal(unlisted.statusCode, 400);
  assert.match(unlisted.body, /not a listed version/);
  const image = await feature.createPreset(identity, "minecraft", body({ id: "new", displayName: "V", spec: { version: "1.21.4", runtime_image: `example.invalid/x@sha256:${"0".repeat(64)}` } }));
  assert.equal(image.statusCode, 400);
  assert.match(image.body, /spec\.runtime_image: not set from the console/, "a runtime image comes only from a reviewed Git preset");
  const racing = presetsFeature(ports().store, documents);
  const [first, second] = await Promise.all([
    racing.createPreset(identity, "minecraft", body({ id: "same", displayName: "One", spec })),
    racing.createPreset(identity, "minecraft", body({ id: "same", displayName: "Two", spec })),
  ]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [202, 409], "two new presets with one id: the first keeps it");
  await assert.rejects(feature.createPreset(identity, "minecraft", "not json"), InvalidBodyError, "the dispatcher answers it 400 invalid_json");
  assert.equal((await feature.createPreset(identity, "no-such-game", body({}))).statusCode, 404);
  const offline = presetsFeature(ports().store, { read: async () => { throw new Error("offline"); } });
  assert.equal((await offline.createPreset(identity, "minecraft", body({ id: "new", displayName: "V", spec }))).statusCode, 502);
});
