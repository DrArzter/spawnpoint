import assert from "node:assert/strict";
import test from "node:test";

import { arrange, defaultLayout, gapAt, layoutKey, stretch, loadLayout, merge, move, parseLayout, readLayoutText, resize, saveLayout, serialiseLayout, setHidden, step, type CardPlace, type CardRule, type HomeLayout } from "../src/core/home-layout.ts";

// ADR-0128: the layout of the Home cards as a pure module. Cards never overlap, the space a moved card leaves
// closes upwards, a card this person may not see keeps its place, and a stored value that does not pass is ignored.

const rules: readonly CardRule[] = [
  { id: "a", x: 0, y: 0, w: 8, h: 4 },
  { id: "b", x: 8, y: 0, w: 4, h: 4 },
  { id: "c", x: 0, y: 4, w: 12, h: 2 },
  { id: "wide", x: 0, y: 6, w: 12, h: 5, minW: 8, minH: 5 },
];
const all = new Set(rules.map((rule) => rule.id));
const at = (layout: HomeLayout, shown: ReadonlySet<string> = all) => Object.fromEntries(arrange(layout, shown).map((card) => [card.id, [card.x, card.y, card.w, card.h]]));

function overlapping(places: readonly CardPlace[]): boolean {
  return places.some((a) => places.some((b) => a.id < b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
}

test("the default layout stands as its rules say, with no overlap", () => {
  const layout = defaultLayout(rules);
  assert.deepEqual(at(layout), { a: [0, 0, 8, 4], b: [8, 0, 4, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
  assert.equal(overlapping(arrange(layout, all)), false);
});

test("a moved card takes its place, pushes down what it lands on, and the space it leaves closes upwards", () => {
  const moved = move(defaultLayout(rules), all, "c", 0, 0);
  assert.deepEqual(at(moved), { c: [0, 0, 12, 2], a: [0, 2, 8, 4], b: [8, 2, 4, 4], wide: [0, 6, 12, 5] });
  assert.equal(overlapping(arrange(moved, all)), false);
  // A card dropped under the last card comes up to it: no gap.
  assert.deepEqual(at(move(defaultLayout(rules), all, "b", 8, 40)).b, [8, 11, 4, 4]);
});

test("moving down, a card passes the next one when its bottom edge crosses that card's middle, not before", () => {
  const layout = defaultLayout(rules);
  assert.equal(move(layout, all, "a", 0, 1), layout, "one row down: its bottom is at the next card's middle, nothing changes");
  assert.deepEqual(at(move(layout, all, "a", 0, 2)), { b: [8, 0, 4, 4], c: [0, 4, 12, 2], a: [0, 6, 8, 4], wide: [0, 10, 12, 5] });
});

test("a move keeps a card on the grid: no column before the first or past the twelfth", () => {
  assert.deepEqual(at(move(defaultLayout(rules), all, "b", 40, 0)).b, [8, 0, 4, 4]);
  assert.deepEqual(at(move(defaultLayout(rules), all, "b", -3, 0)).b.slice(0, 1), [0]);
});

test("a resize keeps the card's corner, its least size and the twelve columns; what it covers goes under it", () => {
  const layout = defaultLayout(rules);
  assert.deepEqual(at(resize(layout, all, rules, "a", 12, 4)), { a: [0, 0, 12, 4], b: [8, 4, 4, 4], c: [0, 8, 12, 2], wide: [0, 10, 12, 5] });
  assert.deepEqual(at(resize(layout, all, rules, "a", 1, 1)).a, [0, 0, 3, 2], "3 columns and 2 rows at least");
  assert.deepEqual(at(resize(layout, all, rules, "wide", 3, 2)).wide, [0, 6, 8, 5], "a card's own least size");
  assert.deepEqual(at(resize(layout, all, rules, "b", 9, 99)).b, [8, 0, 4, 12], "never past the last column, never over 12 rows");
});

test("the keyboard: a column left or right, or past the next card above or below; the same layout when it cannot", () => {
  const layout = defaultLayout(rules);
  assert.equal(step(layout, all, "a", "up"), layout);
  assert.equal(step(layout, all, "a", "left"), layout);
  assert.equal(step(layout, all, "wide", "down"), layout);
  assert.deepEqual(at(step(layout, all, "a", "down")), { b: [8, 0, 4, 4], c: [0, 4, 12, 2], a: [0, 6, 8, 4], wide: [0, 10, 12, 5] });
  assert.deepEqual(at(step(layout, all, "c", "up")).c, [0, 0, 12, 2]);
  const right = step(layout, all, "a", "right");
  assert.equal(at(right).a[0], 1);
  assert.equal(overlapping(arrange(right, all)), false);
});

test("a hidden card leaves no gap and comes back at the end", () => {
  const hidden = setHidden(defaultLayout(rules), "c", true);
  assert.deepEqual(at(hidden), { a: [0, 0, 8, 4], b: [8, 0, 4, 4], wide: [0, 4, 12, 5] });
  assert.deepEqual(at(setHidden(hidden, "c", false)).c, [0, 9, 12, 2]);
});

test("a card this person may not see is not drawn and keeps its stored place for when the permission returns", () => {
  const layout = defaultLayout(rules);
  const without = new Set(["b", "c", "wide"]);
  assert.deepEqual(at(layout, without), { b: [8, 0, 4, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
  assert.deepEqual(at(layout, new Set(["c", "wide"])), { c: [0, 0, 12, 2], wide: [0, 2, 12, 5] }, "the space of cards not drawn closes");
  const moved = move(layout, without, "wide", 0, 0);
  assert.deepEqual(moved.cards.find((card) => card.id === "a"), layout.cards.find((card) => card.id === "a"));
  assert.equal(overlapping(arrange(moved, all)), false, "when it returns, nothing overlaps");
});

test("a stored layout meets the cards the panel has now: an unknown card is dropped, a new one goes to the end", () => {
  const stored: HomeLayout = { version: 1, cards: [{ id: "gone", x: 0, y: 0, w: 6, h: 2, hidden: false }, { id: "b", x: 0, y: 2, w: 4, h: 4, hidden: false }] };
  const merged = merge(stored, rules);
  assert.deepEqual(merged.cards.map((card) => card.id), ["b", "a", "c", "wide"]);
  assert.deepEqual(at(merged), { b: [0, 0, 4, 4], a: [0, 4, 8, 4], c: [0, 8, 12, 2], wide: [0, 10, 12, 5] });
  assert.deepEqual(merge(null, rules), defaultLayout(rules));
});

test("a value that is not a version 1 layout is refused, whole", () => {
  const good = { version: 1, cards: [{ id: "a", x: 0, y: 0, w: 8, h: 4, hidden: false }] };
  assert.deepEqual(parseLayout(good, rules), good);
  const card = good.cards[0]!;
  const bad: unknown[] = [
    null, "x", [], { version: 2, cards: [] }, { version: 1 }, { version: 1, cards: [null] },
    { version: 1, cards: [{ ...card, x: -1 }] }, { version: 1, cards: [{ ...card, x: 6 }] }, { version: 1, cards: [{ ...card, w: 2 }] },
    { version: 1, cards: [{ ...card, h: 1 }] }, { version: 1, cards: [{ ...card, h: 13 }] }, { version: 1, cards: [{ ...card, y: 1.5 }] },
    { version: 1, cards: [{ ...card, hidden: "no" }] }, { version: 1, cards: [{ ...card, id: "" }] }, { version: 1, cards: [card, card] },
    { version: 1, cards: [{ id: "wide", x: 0, y: 0, w: 6, h: 5, hidden: false }] },
  ];
  for (const value of bad) assert.equal(parseLayout(value, rules), null, JSON.stringify(value));
  assert.equal(readLayoutText("{not json", rules), null);
  assert.deepEqual(readLayoutText(serialiseLayout(defaultLayout(rules), 2), rules), defaultLayout(rules), "an exported file reads back");
});

test("the layout is kept under one key for each identity; a value that does not pass, or none, gives the default", () => {
  const kept = new Map<string, string>();
  const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } };
  assert.equal(layoutKey("identity-owner"), "spawnpoint.homeLayout.v1.identity-owner");
  const moved = move(defaultLayout(rules), all, "c", 0, 0);
  saveLayout(store, "one", moved, rules);
  assert.deepEqual(JSON.parse(kept.get("spawnpoint.homeLayout.v1.one")!).cards[0], { id: "a", x: 0, y: 2, w: 8, h: 4, hidden: false }, "JSON, version 1, camelCase");
  assert.deepEqual(loadLayout(store, "one", rules), moved);
  assert.deepEqual(loadLayout(store, "two", rules), defaultLayout(rules), "another identity has its own");
  kept.set(layoutKey("two"), "{\"version\":3}");
  assert.deepEqual(loadLayout(store, "two", rules), defaultLayout(rules));
  saveLayout(store, "one", defaultLayout(rules), rules);
  assert.equal(kept.has(layoutKey("one")), false, "the default is not kept, so a later default reaches this person");
  assert.deepEqual(loadLayout(null, "one", rules), defaultLayout(rules));
});

test("a hole is closed on the screen: the card on its right grows left, a card at the row's end grows right, a card grows down to the foot", () => {
  const boxes = [
    { i: "a", x: 0, y: 0, w: 5, h: 4 },
    { i: "b", x: 7, y: 0, w: 3, h: 4 },
    { i: "c", x: 0, y: 4, w: 12, h: 2 },
    { i: "d", x: 0, y: 6, w: 4, h: 2 },
    { i: "e", x: 4, y: 6, w: 8, h: 5 },
  ];
  const drawn = Object.fromEntries(stretch(boxes).map((box) => [box.i, [box.x, box.y, box.w, box.h]]));
  assert.deepEqual(drawn.b, [5, 0, 7, 4], "b takes the hole on its left and the one at the row's end");
  assert.deepEqual(drawn.a, [0, 0, 5, 4], "a keeps its width: the hole went to its neighbour");
  assert.deepEqual(drawn.d, [0, 6, 4, 5], "d is drawn down to the foot");
  const cells = Object.values(drawn).reduce((sum, [, , w, h]) => sum + w! * h!, 0);
  assert.equal(cells, 12 * 11, "every cell is drawn by one card");
});

test("the card the person last sized is drawn at the size they chose; the input boxes are not changed", () => {
  const boxes = [{ i: "a", x: 0, y: 0, w: 8, h: 4 }, { i: "b", x: 0, y: 4, w: 12, h: 2 }];
  assert.deepEqual(stretch(boxes, { id: "a", across: true, down: true })[0], { i: "a", x: 0, y: 0, w: 8, h: 4 });
  assert.deepEqual(stretch(boxes)[0], { i: "a", x: 0, y: 0, w: 12, h: 4 });
  assert.equal(boxes[0]!.w, 8);
});

test("a card the person made narrower still grows down into a hole, and one made shorter still grows across", () => {
  const boxes = [
    { i: "r", x: 0, y: 0, w: 5, h: 8 },
    { i: "h", x: 5, y: 0, w: 4, h: 2 },
    { i: "a", x: 9, y: 0, w: 3, h: 8 },
  ];
  assert.deepEqual(stretch(boxes, { id: "h", across: true, down: false })[1], { i: "h", x: 5, y: 0, w: 4, h: 8 }, "narrowed: it fills the room under it");
  const wide = [{ i: "h", x: 0, y: 0, w: 8, h: 2 }, { i: "f", x: 0, y: 4, w: 12, h: 2 }];
  assert.deepEqual(stretch(wide, { id: "h", across: false, down: true })[0], { i: "h", x: 0, y: 0, w: 12, h: 2 }, "shortened: it fills the room beside it");
});

test("a card dropped into a free gap narrower than itself takes the gap's width; a gap under its least width is no gap", () => {
  const rules = [
    { id: "r", x: 0, y: 0, w: 5, h: 8 },
    { id: "h", x: 5, y: 0, w: 4, h: 2 },
    { id: "a", x: 5, y: 8, w: 7, h: 6 },
  ];
  const shown = new Set(rules.map((rule) => rule.id));
  const others = [{ i: "r", x: 0, y: 0, w: 5, h: 8 }, { i: "h", x: 5, y: 0, w: 4, h: 2 }];
  const fitted = arrange(move(defaultLayout(rules), shown, "a", 5, 0, { pointer: { col: 10.5, row: 0.5 }, others, least: 3 }), shown).find((card) => card.id === "a");
  assert.deepEqual([fitted?.x, fitted?.y, fitted?.w], [9, 0, 3], "beside Hosts, in the room on its right");
  assert.equal(gapAt({ pointer: { col: 11, row: 0.5 }, others: [{ i: "h", x: 0, y: 0, w: 10, h: 2 }], least: 3 }, 7), null, "two free columns are under the least width");
  assert.equal(gapAt({ pointer: { col: 3, row: 0.5 }, others: [], least: 3 }, 7), null, "an open row fits the card as it is");
});
