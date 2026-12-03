import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { homeSpans } from "../src/skins/console/Home.tsx";
import { GridCell, type HomeStep, type StepSpan } from "../src/skins/console/ui/Grid.tsx";

// D5, R8: the game home keeps the accepted column counts (2 from 1024px, 3
// from 1200px, 4 from 2000px), and every row of it reaches both edges, for
// every role and game: with or without release builds and access requests.

const COLUMNS: Readonly<Record<HomeStep, number>> = { 1024: 2, 1200: 3, 2000: 4 };

// Lays the cells out as the grid's auto-placement does, and returns each row's filled columns.
function rows(step: HomeStep, cells: readonly ("full" | number)[]): number[] {
  const columns = COLUMNS[step];
  const filled: number[] = [0];
  for (const cell of cells) {
    const width = cell === "full" ? columns : cell;
    if (filled.at(-1)! + width > columns) filled.push(0);
    filled[filled.length - 1]! += width;
  }
  return filled;
}

const width = (span: StepSpan, step: HomeStep): "full" | number => (span[step] === "full" ? "full" : Number(span[step]));

for (const builds of [true, false]) for (const requests of [true, false]) {
  test(`the home rows reach both edges at 2, 3 and 4 columns (builds: ${builds}, requests: ${requests})`, () => {
    const spans = homeSpans({ builds, requests });
    assert.equal(spans.builds !== null, builds);
    assert.equal(spans.requests !== null, requests);
    for (const step of [1024, 1200, 2000] as const) {
      // Online now (2), Start a world (1), Operations, Release builds, Access requests; Worlds by state is a band under the grid.
      const cells = [2, 1, width(spans.operations, step), ...(spans.builds ? [width(spans.builds, step)] : []), ...(spans.requests ? [width(spans.requests, step)] : [])];
      assert.deepEqual(rows(step, cells).filter((filled) => filled !== COLUMNS[step]), [], `a short row at ${COLUMNS[step]} columns`);
    }
  });
}

test("a per-step span writes one class per step for the home grid's rules", () => {
  const markup = renderToStaticMarkup(createElement(GridCell, { span: { 1024: "full", 1200: "2", 2000: "full" } }, "card"));
  assert.match(markup, /^<div class="c-grid-cell c-span-1024-full c-span-1200-2 c-span-2000-full">/);
});
