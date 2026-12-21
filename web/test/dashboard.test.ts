import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Card } from "../src/skins/console/ui/Card.tsx";
import { useDashboard, type DashboardCard } from "../src/skins/console/ui/Dashboard.tsx";
import { parseRules } from "./support/css.ts";

// The Dashboard contract (ADR-0128): from 1200px the cards stand on a grid as a tiling and can always be moved, by a
// drag from the handle only; there is no Arrange mode. A card is sized by the line it shares with its neighbour. The
// handle and the lines show on hover and focus. One line step sets every head, list header and list row, so row
// lines meet across cards.

const cards: readonly DashboardCard[] = [
  { id: "one", title: "One", node: createElement(Card, { title: "One", children: "1" }), place: { x: 0, y: 0, w: 8, h: 4 } },
  { id: "two", title: "Two", node: createElement(Card, { title: "Two", children: "2" }), place: { x: 8, y: 0, w: 4, h: 2 }, grows: true },
  { id: "absent", title: "Absent", node: null, place: { x: 0, y: 4, w: 12, h: 2 } },
];

function Host({ part }: Readonly<{ part: "actions" | "body" }>): ReactNode {
  return useDashboard({ cards, identityId: "contract-test", label: "Home" })[part];
}

function render(part: "actions" | "body", wide: boolean): string {
  const real = window.matchMedia;
  (window as { matchMedia: unknown }).matchMedia = () => ({ matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined });
  try {
    return renderToStaticMarkup(createElement(Host, { part }));
  } finally {
    (window as { matchMedia: unknown }).matchMedia = real;
  }
}

test("from 1200px the cards stand on the grid: its marker, one Grow, each card at its place, an absent card not drawn", () => {
  const markup = render("body", true);
  assert.match(markup, /^<div class="c-grow" data-layout="grow"><div aria-label="Home" class="c-dash-box" data-layout="dashboard" role="group"><div class="c-dash" style="height:440px">/);
  // 1200px wide, 12 columns, 40px apart: a column is 63.3px; a row is 80px.
  assert.match(markup, /<div class="c-dash-item" data-card="one" style="translate:0px 0px;width:787px;height:440px">/);
  assert.match(markup, /data-card="two" style="translate:827px 0px;width:373px;height:440px"/, "the short card is drawn down to the foot: no hole");
  assert.doesNotMatch(markup, /data-card="absent"/);
  assert.match(markup, /c-card c-card-cell/, "a card is a cell of the ruled panel");
});

test("a card always has its handle, a named button described by the keys, and the lines it shares; nothing else moves it", () => {
  const markup = render("body", true);
  const hint = markup.match(/<span class="c-sr" id="([^"]+)">Drag to move, or press the arrow keys\. Drag a card&#x27;s edge to resize, or press Shift and the arrow keys\.<\/span>/)?.[1];
  assert.ok(hint, "the keys are said once, for a screen reader");
  assert.match(markup, new RegExp(`<button aria-describedby="${hint}" aria-label="Move One" class="c-dash-grip" data-tip="Drag to move, or press the arrow keys\\." type="button">`));
  assert.equal(markup.match(/class="c-dash-grip"/g)?.length, 2);
  assert.deepEqual(markup.match(/<span aria-hidden="true" class="c-dash-line" data-axis="across" data-line="[a-z]+"/g), ['<span aria-hidden="true" class="c-dash-line" data-axis="across" data-line="one"'], "the line after a column, where a column stands after it");
  assert.equal(markup.match(/<span aria-hidden="true" class="c-dash-line" data-axis="down" data-foot="true" data-line="(one|two)" style="transform:translate\(\d+px,432px\);width:\d+px;height:48px">/g)?.length, 2, "the line under each card; the last band's is its last pixels and a gap's height below");
  assert.doesNotMatch(markup, /c-dash-slot|data-lifted|data-dragging/, "at rest nothing is in the hand");
  assert.doesNotMatch(markup, /tabindex/, "the card itself takes no focus");
  assert.match(markup, /<span aria-live="polite" class="c-sr" role="status"><\/span>/, "each move is announced");
});

test("no Arrange mode: the page header gets one menu with the cards to hide, Reset, Export and Import", () => {
  const actions = render("actions", true);
  assert.doesNotMatch(actions, /dashboard\.arrange|dashboard\.done/);
  assert.match(actions, /^<span class="c-overflow"><button aria-label="Layout"[^>]*aria-haspopup="menu"/);
  for (const id of ["dashboard.hide.one", "dashboard.hide.two", "dashboard.reset", "dashboard.export", "dashboard.import"]) assert.match(actions, new RegExp(`data-action="${id.replaceAll(".", "\\.")}"`), id);
  assert.doesNotMatch(actions, /dashboard\.hide\.absent/);
});

test("under 1200px the cards stack as bands in the layout's order, the one that grows is the Grow, and nothing moves", () => {
  const markup = render("body", false);
  assert.doesNotMatch(markup, /c-dash/);
  assert.match(markup, /^<div class="c-grid c-grid-band" data-layout="grid">.*One.*<\/div><div class="c-grow" data-layout="grow"><div class="c-grid c-grid-band" data-layout="grid">.*Two/s);
  assert.equal(render("actions", false), "", "no layout menu where nothing can be arranged");
});

const styles = new URL("../src/skins/console/styles/", import.meta.url);
const sheet = readFileSync(new URL("dashboard.css", styles), "utf8");
const rules = parseRules("dashboard.css", sheet);
const ruleOf = (selector: string, context = "") => rules.find((rule) => rule.context === context && rule.selectors.some((item) => item.endsWith(selector)));

test("one line step: a card head, a list header and every list row are exactly one step, a grid row is two and the gap is one (owner rule)", () => {
  const tokens = readFileSync(new URL("tokens.css", styles), "utf8");
  const line = Number(tokens.match(/--c-dash-line: (\d+)px;/)?.[1]);
  const row = Number(tokens.match(/--c-dash-row: (\d+)px;/)?.[1]);
  assert.equal(row, line * 2);
  const step = ruleOf(".c-dash .c-dash-item .c-tracklist-box .c-tracklist-row");
  assert.ok(step);
  assert.deepEqual(step.selectors.map((selector) => selector.replace('html[data-skin="console"] ', "")), [".c-dash .c-card-head", ".c-dash .c-dash-item .c-tracklist-head", ".c-dash .c-dash-item .c-tracklist-box .c-tracklist-row"]);
  assert.equal(step.declarations.get("height"), "var(--c-dash-line)");
  assert.equal(step.declarations.get("box-sizing"), "border-box");
  assert.equal(step.declarations.get("padding-block"), "0");
  const source = readFileSync(new URL("../src/skins/console/ui/Dashboard.tsx", import.meta.url), "utf8");
  assert.match(source, /gap: Number\.parseFloat\(style\.getPropertyValue\("--c-dash-line"\)\)/, "cards stand apart by one line step, so the lines of a card that spans a gap still meet its neighbours'");
  assert.match(source, /const stepY = measures\.row \+ measures\.gap;/);
  assert.equal(ruleOf(".c-dash .c-tracklist-row > .c-track")?.declarations.get("white-space"), "nowrap", "a row never takes a second line");
});

test("the handle is hidden until the pointer is over its card or focus is in it; a line's mark until the pointer is on the line", () => {
  assert.equal(ruleOf(".c-dash-grip")?.declarations.get("opacity"), "0");
  assert.equal(ruleOf(".c-dash-grip")?.declarations.get("touch-action"), "none");
  assert.equal(ruleOf(".c-dash-item:is(:focus-within, [data-lifted]) > .c-dash-grip")?.declarations.get("opacity"), "1");
  assert.equal(ruleOf(".c-dash-item:hover > .c-dash-grip", "@media (hover: hover)")?.declarations.get("opacity"), "1");
  assert.equal(ruleOf(".c-dash-item > .c-dash-grip", "@media (hover: none)")?.declarations.get("opacity"), "1", "a touch screen has no hover");
  assert.equal(ruleOf(".c-dash-line")?.declarations.get("touch-action"), "none");
  assert.equal(ruleOf(".c-dash-line::after")?.declarations.get("opacity"), "0");
  assert.equal(ruleOf(".c-dash-line:hover::after", "@media (hover: hover)")?.declarations.get("opacity"), "1");
  assert.equal(ruleOf(".c-dash-line[data-active]::after")?.declarations.get("opacity"), "1", "the line a person moves stays marked");
});

test("the Grow that holds the grid is as tall as the grid, so the frame and the rail stay as long as the page", () => {
  const page = parseRules("page.css", readFileSync(new URL("page.css", styles), "utf8"));
  const rule = page.find((item) => item.selectors.some((selector) => selector.endsWith(".c-grow:has(> .c-dash-box)")));
  assert.ok(rule);
  assert.ok(rule.selectors.some((selector) => selector.endsWith(".c-grow > .c-dash-box")));
  assert.equal(rule.declarations.get("flex"), "1 0 auto");
});

test("a card glides to its place; the card in the hand only shrinks, and the marker takes no pointer", () => {
  assert.match(ruleOf(".c-dash-item")?.declarations.get("transition") ?? "", /^translate var\(--c-d2\) var\(--c-ease\), scale var\(--c-d2\) var\(--c-ease\), width var\(--c-d2\) var\(--c-ease\), height var\(--c-d2\) var\(--c-ease\)$/);
  assert.equal(ruleOf('.c-dash-item[data-lifted="move"]')?.declarations.get("transition"), "scale var(--c-d2) var(--c-ease)");
  assert.equal(ruleOf(".c-dash-slot")?.declarations.get("pointer-events"), "none");
});

test("the grid is drawn from the tiling by our own code: no grid library", () => {
  const source = readFileSync(new URL("../src/skins/console/ui/Dashboard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /react-grid-layout/);
  assert.doesNotMatch(readFileSync(new URL("../package.json", import.meta.url), "utf8"), /react-grid-layout/);
  assert.match(source, /place\(now\.base, rules, shown, now\.id,/, "the preview and the drop read one function");
});
