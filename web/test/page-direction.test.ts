import assert from "node:assert/strict";
import { test } from "node:test";

import { placeOf, tabTraverse, traverse } from "../src/routing.ts";

// A page switch travels the way the hierarchy goes: deeper is forward, up or
// earlier on the rail is back, and the same place has no direction.

// Each case reads "from > to = direction".
const CASES: Readonly<Record<string, readonly string[]>> = {
  "a list to one of its items goes forward, and back up goes back": [
    "#/worlds/mc > #/worlds/mc/rostik = forward",
    "#/home/mc > #/worlds/mc/rostik = forward",
    "#/worlds/mc/rostik > #/worlds/mc = back",
    "#/worlds/mc/rostik/metrics > #/home/mc = back",
  ],
  "a deep page to a section page goes back, whichever section": [
    "#/worlds/mc/rostik > #/releases/mc = back",
    "#/worlds/mc/rostik/backups > #/access/users = back",
    "#/worlds/mc/rostik > #/profile = back",
  ],
  "a game's home is one level below the root Home (step 6)": [
    "#/home > #/home/mc = forward",
    "#/home/mc > #/home = back",
  ],
  "two pages of one depth follow the rail's order": [
    "#/home > #/worlds/mc = forward",
    "#/worlds/mc > #/releases/mc = forward",
    "#/releases/mc > #/profile = forward",
    "#/profile > #/home = back",
    "#/access/roles > #/worlds/mc = back",
  ],
  "the same place, another game, has no direction": [
    "#/worlds/minecraft > #/worlds/factorio = none",
    "#/worlds/minecraft/rostik > #/worlds/factorio/megabase = none",
    "#/releases/minecraft > #/releases/factorio = none",
  ],
};

for (const [name, cases] of Object.entries(CASES)) {
  test(name, () => {
    for (const line of cases) {
      const [route, expected] = line.split(" = ");
      const [from, to] = route.split(" > ");
      assert.equal(traverse(from, to), expected, line);
    }
  });
}

test("old aliases sit with the worlds, and a query does not change the place", () => {
  assert.deepEqual(placeOf("#/overview/mc"), placeOf("#/worlds/mc"));
  assert.deepEqual(placeOf("#/metrics/mc"), placeOf("#/worlds/mc"));
  assert.equal(placeOf("#/worlds/mc/rostik?x=1").depth, 2);
  assert.equal(placeOf("#/home/mc").depth, 1, "a game's home is one level below the root Home");
  assert.equal(placeOf("#/home").depth, 0);
  assert.equal(placeOf("#/worlds").depth, 0);
  assert.equal(placeOf("#/home").section, 0);
});

test("a tab switch follows the tab bar, and another world has no direction", () => {
  for (const line of [
    "#/worlds/mc/rostik > #/worlds/mc/rostik/backups = forward",
    "#/worlds/mc/rostik/metrics > #/worlds/mc/rostik/console = back",
    "#/worlds/mc/rostik/releases > #/worlds/mc/creative/releases = none",
    "#/worlds/mc/rostik/whitelist > #/worlds/mc/rostik/whitelist = none",
  ]) {
    const [route, expected] = line.split(" = ");
    const [from, to] = route.split(" > ");
    assert.equal(tabTraverse(from, to), expected, line);
  }
});
