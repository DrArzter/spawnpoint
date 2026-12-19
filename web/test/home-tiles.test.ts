import assert from "node:assert/strict";
import test from "node:test";

import { COLUMNS, type CardRule } from "../src/core/home-layout.ts";
import { boxes, drop, fromPlaces, ids, place, project, size, targetsAt, unsound, without, type TileBox, type Tiling } from "../src/core/home-tiles.ts";

// The tiling proposed for ADR-0128: a hole and an overlap cannot be written down, what is kept is what is drawn, and
// one function answers a drag for the preview and for the drop.

// The Home cards, as RootHome places them.
const rules: readonly CardRule[] = [
  { id: "running", x: 0, y: 0, w: 7, h: 4 },
  { id: "attention", x: 7, y: 0, w: 5, h: 4 },
  { id: "notifications", x: 0, y: 4, w: 4, h: 7 },
  { id: "games", x: 4, y: 4, w: 8, h: 3 },
  { id: "hosts", x: 4, y: 7, w: 8, h: 4 },
  { id: "thisMonth", x: 0, y: 11, w: 12, h: 6, minW: 8, minH: 5 },
];
const all = new Set(rules.map((rule) => rule.id));
const home = () => fromPlaces(rules.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })));
const at = (layout: Tiling) => Object.fromEntries(boxes(layout).map((box) => [box.id, [box.x, box.y, box.w, box.h]]));

/** Every cell under the foot covered exactly once: no hole and no overlap. */
function tiled(drawn: readonly TileBox[]): boolean {
  const foot = Math.max(0, ...drawn.map((box) => box.y + box.h));
  const cells = new Map<string, number>();
  for (const box of drawn) {
    if (box.x < 0 || box.x + box.w > COLUMNS || box.y < 0) return false;
    for (let x = box.x; x < box.x + box.w; x += 1) for (let y = box.y; y < box.y + box.h; y += 1) cells.set(`${x}:${y}`, (cells.get(`${x}:${y}`) ?? 0) + 1);
  }
  return cells.size === foot * COLUMNS && [...cells.values()].every((count) => count === 1);
}

test("the default Home is a tiling as it stands: the same boxes, in bands, columns and stacks", () => {
  const layout = home();
  assert.deepEqual(at(layout), Object.fromEntries(rules.map((rule) => [rule.id, [rule.x, rule.y, rule.w, rule.h]])));
  assert.deepEqual(layout.bands.map((band) => band.columns.map((column) => column.tiles.map((tile) => tile.id))), [[["running"], ["attention"]], [["notifications"], ["games", "hosts"]], [["thisMonth"]]]);
  assert.equal(unsound(layout, rules), null);
  assert.equal(tiled(boxes(layout)), true);
});

test("a card taken out leaves no hole: the card beside it or over it takes its room", () => {
  assert.deepEqual(at(without(home(), "attention")).running, [0, 0, 12, 4]);
  assert.deepEqual(at(without(home(), "games")).hosts, [4, 4, 8, 7]);
  assert.deepEqual(at(without(home(), "notifications")), { running: [0, 0, 7, 4], attention: [7, 0, 5, 4], games: [0, 4, 12, 3], hosts: [0, 7, 12, 4], thisMonth: [0, 11, 12, 6] });
});

test("a card dropped beside another takes part of that card's width and the band's height", () => {
  const next = drop(home(), rules, "games", { card: "attention", side: "left" })!;
  const drawn = at(next);
  assert.deepEqual([drawn.running, drawn.games, drawn.attention], [[0, 0, 6, 4], [6, 0, 3, 4], [9, 0, 3, 4]], "attention gives two columns and keeps its least width; the third comes from the widest card");
  assert.deepEqual(drawn.hosts, [4, 4, 8, 7], "the card under the place it left takes that room");
  assert.equal(tiled(boxes(next)), true);
});

test("a card dropped over or under another shares that card's column; the band grows only for a least height", () => {
  const next = drop(home(), rules, "attention", { card: "notifications", side: "bottom" })!;
  assert.deepEqual(at(next), { running: [0, 0, 12, 4], notifications: [0, 4, 4, 4], attention: [0, 8, 4, 3], games: [4, 4, 8, 3], hosts: [4, 7, 8, 4], thisMonth: [0, 11, 12, 6] });
  // Two rows cannot hold two cards of two rows each and stay two rows: the band grows by what is missing.
  const tight: Tiling = { version: 2, bands: [{ columns: [{ w: 6, tiles: [{ id: "running", h: 3 }] }, { w: 6, tiles: [{ id: "attention", h: 3 }] }] }, { columns: [{ w: 12, tiles: [{ id: "games", h: 2 }] }] }] };
  assert.deepEqual(at(drop(tight, rules, "games", { card: "running", side: "top" })!), { games: [0, 0, 6, 2], running: [0, 2, 6, 2], attention: [6, 0, 6, 4] });
});

test("a card that cannot stand at a target is refused there, and the pointer's next target is taken", () => {
  // This month needs eight columns: no column beside Notifications can hold it.
  assert.equal(drop(home(), rules, "thisMonth", { card: "notifications", side: "top" }), null);
  const placed = place(home(), rules, all, "thisMonth", { col: 1, row: 6 });
  assert.equal(unsound(placed, rules), null);
  assert.equal(at(placed).thisMonth![2], 12, "it takes a band of its own");
});

test("a size moves one line: the line to the next column, the line to the next card, or the band's foot", () => {
  const wide = size(home(), rules, "running", { w: 9 });
  assert.deepEqual([at(wide).running, at(wide).attention], [[0, 0, 9, 4], [9, 0, 3, 4]]);
  assert.deepEqual(at(size(home(), rules, "running", { w: 11 })).attention, [9, 0, 3, 4], "the line stops at the neighbour's least width");
  assert.deepEqual(at(size(home(), rules, "attention", { w: 3 })), at(home()), "the end column has no line across to move");
  const inner = size(home(), rules, "games", { h: 5 });
  assert.deepEqual([at(inner).games, at(inner).hosts, at(inner).notifications], [[4, 4, 8, 5], [4, 9, 8, 2], [0, 4, 4, 7]]);
  const foot = size(home(), rules, "hosts", { h: 6 });
  assert.deepEqual([at(foot).hosts, at(foot).notifications, at(foot).thisMonth], [[4, 7, 8, 6], [0, 4, 4, 9], [0, 13, 12, 6]]);
});

test("no ratchet: a size and its way back give the same tiling, and one side never changes the other", () => {
  const start = home();
  for (const id of ids(start)) {
    const box = boxes(start).find((item) => item.id === id)!;
    assert.deepEqual(size(size(start, rules, id, { h: box.h + 2 }), rules, id, { h: box.h }), start, `${id} down and back`);
    const widened = size(start, rules, id, { w: box.w + 1 });
    assert.deepEqual(size(widened, rules, id, { w: box.w }), start, `${id} across and back`);
    assert.equal(boxes(widened).find((item) => item.id === id)!.h, box.h, "a width leaves the height");
  }
});

test("a drag over its own card, or a drop at its own place, changes nothing", () => {
  assert.deepEqual(place(home(), rules, all, "running", { col: 2, row: 1 }), home());
  assert.deepEqual(targetsAt(home(), "running", { col: 2, row: 1 }), []);
});

test("a card this person does not see gives its room away, and comes back to its place", () => {
  const seen = new Set([...all].filter((id) => id !== "hosts"));
  assert.deepEqual(at(project(home(), seen)).games, [4, 4, 8, 7]);
  const moved = place(home(), rules, seen, "running", { col: 6, row: 16.9 });
  assert.equal(unsound(moved, rules), null);
  assert.ok(ids(moved).includes("hosts"), "the card that is not drawn is still kept");
  assert.equal(tiled(boxes(project(moved, seen))), true);
});

test("any run of drags and sizes: no hole, no overlap, no card under its least size, and the preview is the landing", () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  for (let run = 0; run < 60; run += 1) {
    let layout = home();
    const shown = new Set([...all].filter(() => random() > 0.15));
    if (shown.size < 2) continue;
    for (let turn = 0; turn < 60; turn += 1) {
      const id = pick([...shown]);
      const before = layout;
      const drawnBefore = boxes(project(layout, shown));
      const foot = Math.max(...drawnBefore.map((box) => box.y + box.h));
      if (random() < 0.6) {
        const pointer = { col: random() * COLUMNS, row: random() * (foot + 2) - 0.5 };
        // The preview, asked twice along the way, and the drop: one value.
        const preview = place(layout, rules, shown, id, pointer);
        place(layout, rules, shown, pick([...shown]), { col: random() * COLUMNS, row: random() * foot });
        layout = place(layout, rules, shown, id, pointer);
        assert.deepEqual(boxes(project(layout, shown)), boxes(project(preview, shown)), "preview and landing");
      } else {
        const box = drawnBefore.find((item) => item.id === id)!;
        const wanted = random() < 0.5 ? { w: box.w + Math.round(random() * 8 - 4) } : { h: box.h + Math.round(random() * 8 - 4) };
        layout = size(layout, rules, id, wanted);
        const after = boxes(layout).find((item) => item.id === id)!;
        const was = boxes(before).find((item) => item.id === id)!;
        if ("w" in wanted) assert.equal(after.h, was.h, "a width leaves the height");
        else assert.equal(after.w, was.w, "a height leaves the width");
      }
      assert.equal(unsound(layout, rules), null, `run ${run} turn ${turn}`);
      assert.deepEqual([...ids(layout)].sort(), [...all].sort(), "every card is kept once");
      assert.equal(tiled(boxes(layout)), true, "the whole tiling");
      const drawn = boxes(project(layout, shown));
      assert.equal(tiled(drawn), true, `what is drawn, run ${run} turn ${turn}`);
      assert.equal(unsound(project(layout, shown), rules), null);
      assert.deepEqual(drawn.map((box) => box.id).sort(), [...shown].sort());
    }
  }
});
