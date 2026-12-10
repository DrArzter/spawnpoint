import assert from "node:assert/strict";
import test from "node:test";

import { runBuilderCli } from "../src/builder/cli.ts";

const files = (contents: Record<string, unknown>) => ({
  readJson: (path: string) => contents[path],
  writeJson: (path: string, value: unknown) => { contents[path] = value; },
});

test("spec-errors prints valid and the count, and the errors on standard error", () => {
  const schema = { type: "object", required: ["version"], properties: { version: { type: "string" } } };
  assert.deepEqual(runBuilderCli(["spec-errors", "spec", "schema"], files({ spec: { version: "1" }, schema })),
    { code: 0, stdout: ["valid=true", "errors=0"], stderr: [] });
  assert.deepEqual(runBuilderCli(["spec-errors", "spec", "schema"], files({ spec: { version: 1 }, schema })),
    { code: 1, stdout: ["valid=false", "errors=1"], stderr: ["error: spec.version: must be string"] });
});

test("an unknown command or a wrong argument count prints the usage", () => {
  for (const argv of [[], ["nope"], ["spec-errors", "one"]]) {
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

test("recover-releases writes the catalog with every found release", () => {
  const catalog = { presets: [{ id: "space", releases: ["1.1"], latest_release: "1.1" }] };
  const found = [
    { id: "space", release: "1.1", created_at: "2026-02-01T00:00:00Z", listed: true, revision: { source_commit: "c" } },
    { id: "space", release: "1.0", created_at: "2026-01-01T00:00:00Z", listed: false, revision: { source_commit: "c" } },
  ];
  const contents: Record<string, unknown> = { catalog, found };
  assert.deepEqual(runBuilderCli(["recover-releases", "catalog", "found", "out"], files(contents)),
    { code: 0, stdout: ["result=recovered", "recovered=1"], stderr: [] });
  assert.deepEqual((contents.out as typeof catalog).presets[0]?.releases, ["1.0", "1.1"]);
  assert.equal(runBuilderCli(["recover-releases", "catalog", "catalog", "out"], files(contents)).code, 1);
});
