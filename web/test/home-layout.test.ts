import assert from "node:assert/strict";
import test from "node:test";

import { arrange, defaultLayout, layoutKey, loadLayout, merge, parseLayout, readLayoutText, saveLayout, serialiseLayout, setHidden, step, type HomeLayout } from "../src/core/home-layout.ts";
import { COLUMNS, unsound, type CardRule } from "../src/core/home-tiles.ts";

// ADR-0128: the layout a person keeps is a tiling and the cards they hid. It is read from this version's key, else
// from version 1's boxes, and a value that does not pass counts as none.

const rules: readonly CardRule[] = [
  { id: "a", x: 0, y: 0, w: 8, h: 4 },
  { id: "b", x: 8, y: 0, w: 4, h: 4 },
  { id: "c", x: 0, y: 4, w: 12, h: 2 },
  { id: "wide", x: 0, y: 6, w: 12, h: 5, minW: 8, minH: 5 },
];
const all = new Set(rules.map((rule) => rule.id));
const at = (layout: HomeLayout, shown: ReadonlySet<string> = all) => Object.fromEntries(arrange(layout, shown).map((card) => [card.id, [card.x, card.y, card.w, card.h]]));

function whole(layout: HomeLayout, shown: ReadonlySet<string> = all): boolean {
  const drawn = arrange(layout, shown);
  const foot = Math.max(0, ...drawn.map((box) => box.y + box.h));
  return drawn.reduce((cells, box) => cells + box.w * box.h, 0) === foot * COLUMNS && unsound(layout, rules) === null;
}

function memory(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
}

test("the default layout stands as its rules say; rules that are no tiling give each card a band", () => {
  assert.deepEqual(at(defaultLayout(rules)), { a: [0, 0, 8, 4], b: [8, 0, 4, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
  const narrow: readonly CardRule[] = [{ id: "a", x: 0, y: 0, w: 10, h: 2 }, { id: "wide", x: 10, y: 0, w: 2, h: 5, minW: 8, minH: 5 }];
  assert.deepEqual(at(defaultLayout(narrow), new Set(["a", "wide"])), { a: [0, 0, 12, 2], wide: [0, 2, 12, 5] });
});

test("a card this person may not see gives its room away and keeps its place", () => {
  const layout = defaultLayout(rules);
  assert.deepEqual(at(layout, new Set(["a", "c", "wide"])), { a: [0, 0, 12, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
  assert.deepEqual(at(layout), { a: [0, 0, 8, 4], b: [8, 0, 4, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
});

test("a hidden card's neighbours take its room; shown again it is a band at the end at its default height", () => {
  const hidden = setHidden(defaultLayout(rules), rules, "b", true);
  assert.deepEqual(hidden.hidden, ["b"]);
  assert.deepEqual(at(hidden), { a: [0, 0, 12, 4], c: [0, 4, 12, 2], wide: [0, 6, 12, 5] });
  assert.equal(setHidden(hidden, rules, "b", true), hidden, "hidden twice is hidden once");
  const back = setHidden(hidden, rules, "b", false);
  assert.deepEqual(back.hidden, []);
  assert.deepEqual(at(back).b, [0, 11, 12, 4]);
  assert.equal(whole(back), true);
});

test("the arrow keys: across past the next column, up and down past the next card, then out of the band, then past the next band", () => {
  const layout = defaultLayout(rules);
  assert.equal(step(layout, rules, all, "a", "left"), layout, "the first column has nothing before it");
  const right = step(layout, rules, all, "a", "right");
  assert.deepEqual([at(right).b![0], at(right).a![0]], [0, at(right).b![2]], "a stands after b");
  const down = step(layout, rules, all, "a", "down");
  assert.deepEqual(at(down), { b: [0, 0, 12, 4], a: [0, 4, 12, 4], c: [0, 8, 12, 2], wide: [0, 10, 12, 5] }, "out of its band, as a band of its own under it");
  const further = step(down, rules, all, "a", "down");
  assert.deepEqual([at(further).c, at(further).a], [[0, 4, 12, 2], [0, 6, 12, 4]], "then past the next band");
  const joined = step(layout, rules, all, "c", "right");
  assert.deepEqual(at(joined).c![1], 0, "a band of its own goes across into the band above it");
  assert.equal(whole(joined), true);
  assert.equal(step(layout, rules, all, "wide", "down"), layout, "the last band has nothing under it");
  assert.equal(step(joined, rules, all, "wide", "left"), joined, "a card that needs eight columns does not fit beside three others");
  for (const next of [right, down, further, joined]) assert.equal(whole(next), true);
});

test("a kept layout against the cards the panel knows: a card it lost is dropped, a new card is a band at the end", () => {
  const stored = setHidden(defaultLayout(rules), rules, "c", true);
  const fewer = rules.filter((rule) => rule.id !== "b");
  assert.deepEqual(at(merge(stored, fewer)), { a: [0, 0, 12, 4], wide: [0, 4, 12, 5] });
  const more: readonly CardRule[] = [...rules, { id: "new", x: 0, y: 11, w: 6, h: 3 }];
  const merged = merge(stored, more);
  assert.deepEqual(arrange(merged, new Set(more.map((rule) => rule.id))).at(-1), { id: "new", x: 0, y: 9, w: 12, h: 3 });
  assert.deepEqual(merged.hidden, ["c"]);
  assert.equal(merge(stored, rules), stored, "nothing to change is the same layout");
  assert.deepEqual(merge(null, rules), defaultLayout(rules));
});

test("a layout passes through its text; a value that is no tiling is refused", () => {
  const layout = setHidden(step(defaultLayout(rules), rules, all, "a", "down"), rules, "c", true);
  assert.deepEqual(readLayoutText(serialiseLayout(layout), rules), layout);
  assert.deepEqual(JSON.parse(serialiseLayout(layout)).version, 2);
  const band = (w: number[], h = 4) => ({ columns: w.map((width, index) => ({ w: width, tiles: [{ id: ["a", "b", "c"][index], h }] })) });
  const refused: unknown[] = [
    null, "text", { version: 3, bands: [], hidden: [] }, { version: 2, bands: "x", hidden: [] },
    { version: 2, bands: [band([8, 3])], hidden: [] },
    { version: 2, bands: [band([8, 4]), band([8, 4])], hidden: [] },
    { version: 2, bands: [band([10, 2])], hidden: [] },
    { version: 2, bands: [band([8, 4], 1)], hidden: [] },
    { version: 2, bands: [{ columns: [{ w: 8, tiles: [{ id: "a", h: 4 }] }, { w: 4, tiles: [{ id: "b", h: 2 }] }] }], hidden: [] },
    { version: 2, bands: [band([8, 4])], hidden: ["a"] },
    { version: 2, bands: [band([8, 4])], hidden: ["c", "c"] },
    { version: 2, bands: [band([8, 4])], hidden: [7] },
    { version: 2, bands: [{ columns: [{ w: 12, tiles: [{ id: "a", h: 4.5 }] }] }], hidden: [] },
  ];
  for (const value of refused) assert.equal(parseLayout(value, rules), null, JSON.stringify(value));
  assert.equal(readLayoutText("{", rules), null);
});

test("version 1's boxes are read as a tiling, with the cards it hid; boxes that give no tiling are refused", () => {
  const one = { version: 1, cards: [
    { id: "a", x: 0, y: 0, w: 8, h: 4, hidden: false },
    { id: "b", x: 8, y: 0, w: 4, h: 2, hidden: false },
    { id: "c", x: 0, y: 4, w: 6, h: 2, hidden: true },
    { id: "wide", x: 0, y: 9, w: 12, h: 5, hidden: false },
  ] };
  const read = parseLayout(one, rules)!;
  assert.deepEqual(at(read), { a: [0, 0, 8, 4], b: [8, 0, 4, 4], wide: [0, 4, 12, 5] }, "the short card fills its band and the hole above the last card closes");
  assert.deepEqual(read.hidden, ["c"]);
  assert.equal(whole(read), true);
  assert.equal(parseLayout({ version: 1, cards: [{ id: "wide", x: 0, y: 0, w: 4, h: 5, hidden: false }, { id: "a", x: 4, y: 0, w: 8, h: 4, hidden: false }] }, rules), null, "a card under its least width");
  assert.equal(parseLayout({ version: 1, cards: [{ id: "a", x: 0, y: 0, w: 8, h: 4 }] }, rules), null);
});

test("one builder gives the storage key, one for each identity and version", () => {
  assert.equal(layoutKey("id-1"), "spawnpoint.homeLayout.v2.id-1");
  assert.equal(layoutKey("id-1", 1), "spawnpoint.homeLayout.v1.id-1");
});

test("the kept layout is read from this version's key, else from version 1's, else the default; a broken value counts as none", () => {
  const moved = step(defaultLayout(rules), rules, all, "a", "down");
  const one = JSON.stringify({ version: 1, cards: [{ id: "c", x: 0, y: 0, w: 12, h: 2, hidden: false }, { id: "a", x: 0, y: 2, w: 8, h: 4, hidden: false }, { id: "b", x: 8, y: 2, w: 4, h: 4, hidden: false }, { id: "wide", x: 0, y: 6, w: 12, h: 5, hidden: false }] });
  assert.deepEqual(loadLayout(memory({ [layoutKey("me")]: serialiseLayout(moved), [layoutKey("me", 1)]: one }), "me", rules), moved);
  assert.deepEqual(at(loadLayout(memory({ [layoutKey("me", 1)]: one }), "me", rules)), { c: [0, 0, 12, 2], a: [0, 2, 8, 4], b: [8, 2, 4, 4], wide: [0, 6, 12, 5] });
  assert.deepEqual(loadLayout(memory({ [layoutKey("me")]: "{broken", [layoutKey("me", 1)]: one }), "me", rules).bands[0]!.columns[0]!.tiles[0]!.id, "c", "a broken value of this version falls back to version 1");
  assert.deepEqual(loadLayout(memory({ [layoutKey("me")]: "{broken" }), "me", rules), defaultLayout(rules));
  assert.deepEqual(loadLayout(memory({ [layoutKey("other")]: serialiseLayout(moved) }), "me", rules), defaultLayout(rules), "another identity's layout");
  assert.deepEqual(loadLayout(null, "me", rules), defaultLayout(rules));
  const refusing = { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); }, removeItem: () => { throw new Error("no storage"); } };
  assert.deepEqual(loadLayout(refusing, "me", rules), defaultLayout(rules));
  assert.doesNotThrow(() => saveLayout(refusing, "me", moved, rules));
});

test("a layout is kept under this version's key and version 1's value goes; the default is not kept", () => {
  const store = memory({ [layoutKey("me", 1)]: "{}" });
  const moved = step(defaultLayout(rules), rules, all, "a", "down");
  saveLayout(store, "me", moved, rules);
  assert.deepEqual([...store.items.keys()], [layoutKey("me")]);
  assert.deepEqual(loadLayout(store, "me", rules), moved);
  saveLayout(store, "me", defaultLayout(rules), rules);
  assert.equal(store.items.size, 0, "so a later default reaches this person, and a reset does not bring version 1 back");
});
