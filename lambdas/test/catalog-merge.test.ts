import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { mergeCatalog, type Catalog, type CatalogSource } from "../src/builder/catalog-merge.ts";

// Each case's `expected` is what the jq merge in aws-preset-catalog-builder.sh
// printed for it, key order included.
const cases: { name: string; hasRevisions: boolean; run: Catalog; existing: Record<string, unknown>; expected: { catalog?: unknown; taken?: string } }[] =
  JSON.parse(readFileSync(new URL("../../server/tests/fixtures/catalog-merge/cases.json", import.meta.url), "utf8"));

for (const { name, hasRevisions, run, existing, expected } of cases) {
  test(`catalog merge: ${name}`, () => {
    const runSource = run.presets[0]?.source as CatalogSource;
    const result = mergeCatalog(run, existing, runSource, hasRevisions);
    if (expected.taken !== undefined) {
      assert.deepEqual(result, { kind: "taken", ids: expected.taken.split(" ") });
    } else {
      assert.equal(result.kind, "merged");
      assert.equal(JSON.stringify(result.kind === "merged" ? result.catalog : null), JSON.stringify(expected.catalog));
    }
  });
}
