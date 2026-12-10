import assert from "node:assert/strict";
import test from "node:test";

import { runBuilderCli } from "../src/builder/cli.ts";

const files = (contents: Record<string, unknown>) => ({ readJson: (path: string) => contents[path] });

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
