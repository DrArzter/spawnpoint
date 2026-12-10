import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { droppedReleases, mergeCatalog, type Catalog, type CatalogSource } from "../src/builder/catalog-merge.ts";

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

test("droppedReleases: the releases of each preset the written catalog no longer lists", () => {
  const published = { presets: [{ id: "kept", releases: ["1.0"] }, { id: "gone", releases: ["1.0", "1.1"] }, { id: "empty" }] };
  const written = { presets: [{ id: "kept", releases: ["1.0", "1.1"] }] };
  assert.deepEqual(droppedReleases(published, written), [{ presetId: "gone", release: "1.0" }, { presetId: "gone", release: "1.1" }]);
  assert.deepEqual(droppedReleases(undefined, written), [], "a first publish drops nothing");
  assert.deepEqual(droppedReleases(written, written), []);
});
