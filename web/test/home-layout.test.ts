import assert from "node:assert/strict";
import test from "node:test";

import { arrange, defaultLayout, fill, fillRows, gapAt, layoutKey, loadLayout, merge, move, parseLayout, readLayoutText, resize, saveLayout, serialiseLayout, setHidden, step, type CardPlace, type CardRule, type HomeLayout } from "../src/core/home-layout.ts";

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

test("the rows a card fills: its own, and the free rows under it down to the next card or the foot", () => {
  const places = arrange({ version: 1, cards: [{ id: "tall", x: 0, y: 0, w: 6, h: 6, hidden: false }, { id: "short", x: 6, y: 0, w: 6, h: 2, hidden: false }, { id: "foot", x: 0, y: 6, w: 6, h: 2, hidden: false }] }, new Set(["tall", "short", "foot"]));
  assert.deepEqual([...fillRows(places)], [["tall", 6], ["short", 8], ["foot", 2]]);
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

test("a card dragged into a free gap beside other cards takes the gap's width, and its own width again past it", () => {
  const rules = [
    { id: "a", x: 0, y: 0, w: 4, h: 8 },
    { id: "b", x: 4, y: 0, w: 5, h: 4 },
    { id: "c", x: 4, y: 4, w: 8, h: 4 },
  ];
  const base = defaultLayout(rules);
  const shown = new Set(["a", "b", "c"]);
  const fitted = arrange(move(base, shown, "c", 9, 1, { rules, pointer: { col: 10.5, row: 1.2 } }), shown).find((card) => card.id === "c");
  assert.deepEqual(fitted && [fitted.x, fitted.y, fitted.w], [9, 0, 3]);
  const over = arrange(move(base, shown, "c", 4, 0, { rules, pointer: { col: 6, row: 0.1 } }), shown).find((card) => card.id === "c");
  assert.equal(over?.w, 8, "over another card the moved card keeps its width and pushes that card down");
});

test("a gap narrower than the card's least width, or as wide as the card, is no gap", () => {
  const others = [{ id: "b", x: 0, y: 0, w: 10, h: 4, hidden: false }];
  assert.equal(gapAt(others, { col: 10.5, row: 1 }, 6, 3), null, "two free columns are under the least width");
  assert.equal(gapAt([], { col: 3, row: 1 }, 6, 3), null, "an open row fits the card as it is");
  assert.deepEqual(gapAt([{ id: "b", x: 0, y: 0, w: 9, h: 4, hidden: false }], { col: 10, row: 2 }, 6, 3), { x: 9, y: 0, w: 3 });
});

test("a card next to a hole stretches into it, so the grid shows no hole, and its stored place stays", () => {
  const places: CardPlace[] = [
    { id: "a", x: 0, y: 0, w: 4, h: 8, hidden: false },
    { id: "b", x: 9, y: 0, w: 3, h: 4, hidden: false },
    { id: "c", x: 4, y: 4, w: 8, h: 3, hidden: false },
    { id: "d", x: 6, y: 7, w: 4, h: 4, hidden: false },
  ];
  const drawn = fill(places);
  assert.deepEqual(drawn.get("b"), { x: 4, y: 0, w: 8, h: 4 }, "b grows left into the free columns beside it");
  assert.deepEqual(drawn.get("d"), { x: 4, y: 7, w: 8, h: 4 }, "d grows left and right");
  assert.deepEqual(drawn.get("a"), { x: 0, y: 0, w: 4, h: 11 }, "a fills down to the foot");
  const cells = [...drawn.values()].reduce((sum, box) => sum + box.w * box.h, 0);
  assert.equal(cells, 12 * 11, "every cell of the grid is drawn by one card");
  assert.equal(places[1]!.w, 3);
});

test("a card moved along its row swaps with the card it lands on, and pushes down a card it lands on lower down", () => {
  const rules = [
    { id: "n", x: 0, y: 0, w: 4, h: 8 },
    { id: "g", x: 4, y: 0, w: 8, h: 4 },
    { id: "r", x: 4, y: 4, w: 4, h: 4 },
    { id: "a", x: 8, y: 4, w: 4, h: 4 },
  ];
  const base = defaultLayout(rules);
  const shown = new Set(rules.map((rule) => rule.id));
  const at = (layout: HomeLayout, id: string) => { const card = arrange(layout, shown).find((item) => item.id === id)!; return [card.x, card.y, card.w]; };
  const swapped = move(base, shown, "n", 8, 0, { rules, pointer: { col: 10, row: 0.5 } });
  assert.deepEqual(at(swapped, "n"), [8, 0, 4], "Notifications takes the right of the top row");
  assert.deepEqual(at(swapped, "g"), [0, 0, 8], "Worlds by game steps left into the columns it left");
  const lower = move(base, shown, "r", 4, 0, { rules, pointer: { col: 8, row: 0.5 } });
  assert.deepEqual(at(lower, "r"), [4, 0, 4]);
  assert.equal(at(lower, "g")[1], 4, "a card whose top is far below the move's row is pushed down, not aside");
});

test("a card dropped at the edge of a card in another row shares that row; in its middle it pushes the card down", () => {
  const rules = [
    { id: "g", x: 0, y: 0, w: 12, h: 4 },
    { id: "r", x: 0, y: 4, w: 6, h: 4 },
    { id: "a", x: 6, y: 4, w: 6, h: 4 },
  ];
  const base = defaultLayout(rules);
  const shown = new Set(rules.map((rule) => rule.id));
  const at = (layout: HomeLayout, id: string) => { const card = arrange(layout, shown).find((item) => item.id === id)!; return [card.x, card.y, card.w]; };
  const shared = move(base, shown, "r", 8, 0, { rules, pointer: { col: 11, row: 1 } });
  assert.deepEqual(at(shared, "r"), [6, 0, 6], "Running now takes the right of the top row");
  assert.deepEqual(at(shared, "g"), [0, 0, 6], "Worlds by game keeps the left");
  const pushed = move(base, shown, "r", 3, 0, { rules, pointer: { col: 6, row: 1 } });
  assert.equal(at(pushed, "g")[1], 4, "dropped in the middle, it pushes the card down");
});

test("a card made narrower gives its width to the card on its right, and keeps its own width after", () => {
  const rules = [
    { id: "g", x: 0, y: 0, w: 8, h: 4 },
    { id: "n", x: 8, y: 0, w: 4, h: 4 },
  ];
  const shown = new Set(["g", "n"]);
  const narrower = resize(defaultLayout(rules), shown, rules, "g", 5, 4);
  const places = arrange(narrower, shown);
  assert.deepEqual(places.map((card) => [card.id, card.x, card.w]), [["g", 0, 5], ["n", 5, 7]]);
  assert.equal(fill(places).get("g")?.w, 5);
  const wider = resize(narrower, shown, rules, "g", 7, 4);
  assert.deepEqual(arrange(wider, shown).map((card) => [card.id, card.x, card.w]), [["g", 0, 7], ["n", 7, 5]]);
});
