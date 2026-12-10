import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { recoverReleases, type FoundRelease } from "../src/builder/release-recovery.ts";

// Each case's `expected` is what the jq in aws-preset-catalog-builder.sh
// printed for it, key order included.
const cases: { name: string; catalog: { presets: Record<string, unknown>[] }; found: FoundRelease[]; expected: unknown }[] =
  JSON.parse(readFileSync(new URL("../../server/tests/fixtures/release-recovery/cases.json", import.meta.url), "utf8"));

for (const { name, catalog, found, expected } of cases) {
  test(`release recovery: ${name}`, () => {
    assert.equal(JSON.stringify(recoverReleases(catalog, found)), JSON.stringify(expected));
  });
}
