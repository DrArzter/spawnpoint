import assert from "node:assert/strict";
import test from "node:test";

import { filledColumns, skeletonRows } from "../src/skins/console/ui/rows.ts";

// A list's skeleton draws as many rows as its content will, so nothing moves when the rows arrive (UI run 2).

test("a list that knows its rows draws them; an exact count from the snapshot wins over what was shown before", () => {
  assert.equal(skeletonRows(4, {}, 2), 4);
  assert.equal(skeletonRows(0, { exact: 5 }, 2), 5);
  assert.equal(skeletonRows(0, { exact: 0 }, 2), 1, "an empty list still holds one placeholder row");
});

test("without a count, the rows shown last time, else a few; never fewer than the snapshot's floor", () => {
  assert.equal(skeletonRows(0, {}, 4), 4);
  assert.equal(skeletonRows(0, {}, undefined), 3);
  assert.equal(skeletonRows(0, { least: 3 }, undefined), 3, "a first visit draws the floor");
  assert.equal(skeletonRows(0, { least: 3 }, 4), 4, "a revisit adds the row only the content knew");
  assert.equal(skeletonRows(0, { least: 5 }, 4), 5, "a new row in the snapshot raises the floor above the last count");
});

test("a loading list leaves out the blank columns it left out the last time, and only those", () => {
  type Row = Readonly<{ detail: string | null }>;
  const columns = [{ id: "item" }, { id: "detail", blank: (row: Row) => row.detail === null }, { id: "part", blank: () => false }];
  const ids = (list: readonly { id: string }[]) => list.map((column) => column.id);
  assert.deepEqual(ids(filledColumns(columns, [{ detail: null }], false)), ["item", "part"], "a column blank in every row goes");
  assert.deepEqual(ids(filledColumns(columns, [], true)), ["item", "detail", "part"], "a first load draws every column");
  assert.deepEqual(ids(filledColumns(columns, [], true, new Set(["detail"]))), ["item", "part"], "a revisit draws the columns the content had");
  assert.deepEqual(ids(filledColumns(columns, [], true, new Set(["item"]))), ["item", "detail", "part"], "a column that cannot be blank always stays");
  assert.deepEqual(ids(filledColumns(columns, [], false, new Set(["detail"]))), ["item", "detail", "part"], "an empty list keeps every column");
});
