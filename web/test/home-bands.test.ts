import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { homeBands } from "../src/skins/console/Home.tsx";
import { Card } from "../src/skins/console/ui/Card.tsx";
import { Grid } from "../src/skins/console/ui/Grid.tsx";

// R14 and D10: the game home's cards under the lists sit in bands of at most two, each card once, for every role
// and game; a band with one card gives it the whole row.
for (const builds of [true, false]) for (const requests of [true, false]) {
  test(`the home bands hold each card once, two at most (builds: ${builds}, requests: ${requests})`, () => {
    const bands = homeBands({ builds, requests });
    const cards = bands.flat();
    assert.deepEqual(cards, ["operations", ...(builds ? ["builds"] : []), ...(requests ? ["requests"] : [])]);
    for (const band of bands) assert.ok(band.length >= 1 && band.length <= 2);
  });
}

test("a band is one ruled panel, and a lone card in it is a cell that the band rule gives the whole row", () => {
  const band = renderToStaticMarkup(createElement(Grid, { kind: "band" }, createElement(Card, { title: "Hosts" }, "x")));
  assert.match(band, /^<div class="c-grid c-grid-band" data-layout="grid"><section class="c-card c-card-cell"/);
});
