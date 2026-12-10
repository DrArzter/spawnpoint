import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

import { schemaErrors } from "../src/domain/json-schema.ts";

// One fixture set for both checkers: the builder's jq (server/scripts/preset.jq)
// and the API's TypeScript. They must print the same lines.
const root = new URL("../../", import.meta.url);
const cases: { name: string; schema: unknown; value: unknown; errors: string[] }[] =
  JSON.parse(readFileSync(new URL("server/tests/fixtures/schema-errors/cases.json", root), "utf8"));

function jqErrors(value: unknown, schema: unknown): string[] {
  const output = execFileSync("jq", ["-L", new URL("server/scripts", root).pathname, "-r", "--argjson", "schema",
    JSON.stringify(schema), 'include "preset"; schema_errors($schema; "spec")'], { input: JSON.stringify(value) });
  return output.toString().split("\n").filter((line) => line.length > 0);
}

for (const { name, schema, value, errors } of cases) {
  test(`schema check: ${name}`, () => {
    assert.deepEqual(schemaErrors(value, schema as never, "spec"), errors, "TypeScript");
    assert.deepEqual(jqErrors(value, schema), errors, "jq");
  });
}
