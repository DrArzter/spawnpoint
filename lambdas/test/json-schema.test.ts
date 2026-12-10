import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import test from "node:test";

import { schemaErrors, unsupportedKeywords } from "../src/domain/json-schema.ts";

// The preset spec check for the API and the builders (through the builder CLI).
const root = new URL("../../", import.meta.url);
const cases: { name: string; schema: unknown; value: unknown; errors: string[] }[] =
  JSON.parse(readFileSync(new URL("server/tests/fixtures/schema-errors/cases.json", root), "utf8"));

for (const { name, schema, value, errors } of cases) {
  test(`schema check: ${name}`, () => {
    assert.deepEqual(schemaErrors(value, schema as never, "spec"), errors);
  });
}

test("every game's preset schema uses only the keywords the check knows", () => {
  const games = new URL("server/games/", root);
  let checked = 0;
  for (const game of readdirSync(games)) {
    const file = new URL(`${game}/preset.schema.json`, games);
    if (!existsSync(file)) continue;
    assert.deepEqual(unsupportedKeywords(JSON.parse(readFileSync(file, "utf8")), game), [], game);
    checked += 1;
  }
  assert.ok(checked >= 3, `expected at least three game schemas, found ${checked}`);
});

test("unsupportedKeywords finds a keyword in a nested subschema", () => {
  assert.deepEqual(unsupportedKeywords({ properties: { a: { anyOf: [{ format: "uri" }] } }, "x-ui": {} }, "s"), ["s.properties.a.anyOf.0: format"]);
});
