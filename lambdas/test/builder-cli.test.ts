import assert from "node:assert/strict";
import test from "node:test";

import { runBuilderCli } from "../src/builder/cli.ts";

// A missing file throws, as readFileSync does.
const files = (contents: Record<string, unknown>) => {
  const read = (path: string) => {
    if (!(path in contents)) throw new Error(`ENOENT: ${path}`);
    return contents[path];
  };
  return {
    readJson: read,
    readText: (path: string) => read(path) as string,
    writeJson: (path: string, value: unknown) => { contents[path] = value; },
    writeText: (path: string, text: string) => { contents[path] = text; },
  };
};

const RELEASE = { version_field: "factorio_version", loader_types: ["factorio"], loader_versioned: false, runtime_image_required: false };
const SCHEMA = { type: "object", required: ["version"], properties: { version: { type: "string" } } };

test("check-preset checks the envelope, then the spec against the game's schema", () => {
  const contents: Record<string, unknown> = {
    game: { release: RELEASE }, schema: SCHEMA,
    good: { schema_version: 2, game: "factorio", id: "space", display_name: "Space", spec: { version: "2.0" } },
    bad: { schema_version: 2, game: "factorio", id: "space", display_name: "Space", spec: { version: 2 } },
    v1: { schema_version: 1, game: "factorio", id: "space", factorio_version: "2.0", loader: { type: "factorio" } },
  };
  const check = (profile: string, directory = "space") => runBuilderCli(["check-preset", `profile=${profile}`, `directory=${directory}`,
    "legacy_game=minecraft", "game_manifest=game", "schema=schema"], files(contents));
  assert.deepEqual(check("good"), { code: 0, stdout: ["valid=true", "errors=0"], stderr: [] });
  assert.deepEqual(check("v1"), { code: 0, stdout: ["valid=true", "errors=0"], stderr: [] });
  assert.deepEqual(check("bad"), { code: 1, stdout: ["valid=false", "errors=1"], stderr: ["error: spec.version: must be string"] });
  assert.deepEqual(check("good", "other"), { code: 1, stdout: ["valid=false", "errors=0"], stderr: [] });
  assert.deepEqual(check("missing"), { code: 1, stdout: ["valid=false", "errors=0"], stderr: [] });
});

test("preset-game and preset-spec read either schema", () => {
  const contents: Record<string, unknown> = {
    game: { release: RELEASE },
    v1: { schema_version: 1, id: "space", factorio_version: "2.0", loader: { type: "factorio" } },
  };
  assert.deepEqual(runBuilderCli(["preset-game", "profile=v1", "legacy_game=minecraft"], files(contents)).stdout, ["game=minecraft"]);
  assert.deepEqual(runBuilderCli(["preset-game", "profile=missing", "legacy_game=minecraft"], files(contents)).stdout, ["game="]);
  assert.equal(runBuilderCli(["preset-spec", "profile=v1", "game_manifest=game", "out=spec"], files(contents)).code, 0);
  assert.equal(contents.spec, '{"version":"2.0"}\n');
});

test("an unknown command or a wrong argument count prints the usage", () => {
  for (const argv of [[], ["nope"], ["check-preset", "profile=one"]]) {
    const result = runBuilderCli(argv, files({}));
    assert.equal(result.code, 2);
    assert.match(result.stderr[0] ?? "", /^usage: builder-cli/);
  }
});

test("merge-catalog writes the merged catalog, or names the ids another source holds", () => {
  const source = { kind: "github-snapshot", origin: "https://github.com/owner/presets", revision: "a".repeat(40) };
  const run = { schema_version: 3, game: "factorio", presets: [{ id: "space", profile_digest: "1", source }] };
  const contents: Record<string, unknown> = { run, published: { presets: [] } };
  assert.deepEqual(runBuilderCli(["merge-catalog", "run", "published", "false", "out"], files(contents)),
    { code: 0, stdout: ["result=merged", "taken="], stderr: [] });
  assert.deepEqual(contents.out, run);
  const held = { presets: [{ id: "space", source: { ...source, origin: "https://github.com/other/presets" } }] };
  assert.deepEqual(runBuilderCli(["merge-catalog", "run", "held", "false", "out"], files({ run, held })),
    { code: 1, stdout: ["result=taken", "taken=space"], stderr: ["error: preset id already held by another source: space"] });
  assert.equal(runBuilderCli(["merge-catalog", "run", "published", "maybe", "out"], files(contents)).code, 2);
});

const COMMIT = "c".repeat(40);
const manifest = (release: string, createdAt: string) => ({
  game: "factorio", release, created_at: createdAt,
  source_profile: { id: "space", repository: "https://github.com/owner/presets", commit: COMMIT },
});
const listing = { Contents: [
  { Key: "releases/factorio/space/1.0/manifest.json" },
  { Key: "releases/factorio/space/1.0/server/mods/a.zip" },
  { Key: "releases/factorio/space/1.1/manifest.json" },
  { Key: "releases/factorio/gone/1.0/manifest.json" },
] };

test("release-candidates writes the manifest keys of the catalog's presets", () => {
  const contents: Record<string, unknown> = { catalog: { presets: [{ id: "space", releases: ["1.1"] }] }, listing };
  assert.deepEqual(runBuilderCli(["release-candidates", "catalog=catalog", "listing=listing", "game=factorio", "out=keys"], files(contents)),
    { code: 0, stdout: ["result=listed", "candidates=2"], stderr: [] });
  assert.equal(contents.keys, "releases/factorio/space/1.0/manifest.json\nreleases/factorio/space/1.1/manifest.json\n");
  assert.deepEqual(runBuilderCli(["release-candidates", "catalog=catalog", "listing=nothing", "game=factorio", "out=keys"], files(contents)),
    { code: 1, stdout: ["result=unlisted", "candidates=0"], stderr: ["warning: could not list published releases"] });
  assert.equal(runBuilderCli(["release-candidates", "catalog=catalog", "listing=listing", "game=../x", "out=keys"], files(contents)).code, 2);
});

test("recover-releases lists every release whose manifest matches, and skips one it could not fetch", () => {
  const contents: Record<string, unknown> = {
    catalog: { presets: [{ id: "space", releases: ["1.1"], latest_release: "1.1" }] },
    listing,
    "m/releases/factorio/space/1.0/manifest.json": manifest("1.0", "2026-01-01T00:00:00Z"),
    "m/releases/factorio/space/1.1/manifest.json": manifest("1.1", "2026-02-01T00:00:00Z"),
  };
  const argv = ["recover-releases", "catalog=catalog", "listing=listing", "manifests=m", "game=factorio", "legacy_game=minecraft", "out=out"];
  assert.deepEqual(runBuilderCli(argv, files(contents)), { code: 0, stdout: ["result=recovered", "recovered=1"], stderr: [] });
  assert.deepEqual(contents.out, { presets: [{ id: "space", releases: ["1.0", "1.1"], latest_release: "1.1",
    built_from: { "1.0": { profile_digest: null, source_commit: COMMIT } } }] });
  delete contents["m/releases/factorio/space/1.0/manifest.json"];
  assert.deepEqual(runBuilderCli(argv, files(contents)).stdout, ["result=recovered", "recovered=0"]);
});

test("assemble-catalog builds the run's catalog, or names the refused preset", () => {
  const source = ["kind=github-snapshot", "origin=https://github.com/owner/presets", `revision=${COMMIT}`, "snapshot_key=k", "snapshot_sha256=s", "legacy_game=minecraft"];
  const contents: Record<string, unknown> = {
    dirs: "space\t1111\tp/space.json\n",
    "p/space.json": { schema_version: 2, game: "factorio", id: "space", display_name: "Space", spec: {} },
  };
  assert.deepEqual(runBuilderCli(["assemble-catalog", ...source, "directories=dirs", "source_revisions=", "out=out"], files(contents)),
    { code: 0, stdout: ["result=assembled", "game=factorio", "presets=1"], stderr: [] });
  assert.deepEqual(contents.out, { schema_version: 3, game: "factorio", presets: [{
    id: "space", display_name: "Space", profile_digest: "1111", build_status: "unbuilt", releases: [], latest_release: null,
    source_commit: COMMIT, source: { kind: "github-snapshot", origin: "https://github.com/owner/presets", revision: COMMIT, snapshot: { key: "k", sha256: "s" } },
  }] });
  contents.dirs = "space\t1111\tp/missing.json\n";
  assert.deepEqual(runBuilderCli(["assemble-catalog", ...source, "directories=dirs", "source_revisions=", "out=out"], files(contents)),
    { code: 1, stdout: ["result=refused", "game=", "presets=0"], stderr: ["error: invalid profile metadata: space"] });
  assert.equal(runBuilderCli(["assemble-catalog", ...source, "directories=dirs"], files(contents)).code, 2);
});
