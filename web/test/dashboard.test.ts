import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Card } from "../src/skins/console/ui/Card.tsx";
import { useDashboard, type DashboardCard } from "../src/skins/console/ui/Dashboard.tsx";
import { parseRules } from "./support/css.ts";

// The Dashboard contract (ADR-0128, owner changes of 2026-12-18): from 1200px the cards stand on a grid and can
// always be moved, by a drag from the handle only; there is no Arrange mode. The handle and the corner show on hover
// and focus. One line step sets every head, list header and list row, so row lines meet across cards.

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
  assert.match(markup, /^<div class="c-grow" data-layout="grow"><div aria-label="Home" class="c-dash-box" data-layout="dashboard" role="group"><div class="react-grid-layout c-dash"/);
  // 1200px wide, 12 columns, 40px apart: a column is 63.3px; a row is 80px.
  assert.match(markup, /class="react-grid-item c-dash-item[^"]*" data-card="one" style="transform:translate\(0px,0px\);.*?width:787px;height:440px/);
  assert.match(markup, /data-card="two" style="transform:translate\(827px,0px\);.*?width:373px;height:440px/, "the short card is drawn down to the foot: no hole");
  assert.doesNotMatch(markup, /data-card="absent"/);
  assert.match(markup, /c-card c-card-cell/, "a card is a cell of the ruled panel");
});

test("a card always has its handle, a named button described by the keys, and its resize corner; nothing else moves it", () => {
  const markup = render("body", true);
  const hint = markup.match(/<span class="c-sr" id="([^"]+)">Drag to move, or press the arrow keys\. Drag to resize, or press Shift and the arrow keys\.<\/span>/)?.[1];
  assert.ok(hint, "the keys are said once, for a screen reader");
  assert.match(markup, new RegExp(`<button aria-describedby="${hint}" aria-label="Move One" class="c-dash-grip" data-tip="Drag to move, or press the arrow keys\\." type="button">`));
  assert.equal(markup.match(/class="c-dash-grip"/g)?.length, 2);
  assert.equal(markup.match(/class="c-dash-size" data-axis="se" data-tip=/g)?.length, 2, "one corner a card, named in its tooltip");
  assert.equal(markup.match(/class="c-dash-size" data-axis="[es]"><\/span>/g)?.length, 4, "and its end and bottom edges");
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
  assert.match(source, /margin: \[measures\.gap, measures\.gap\]/);
  assert.equal(ruleOf(".c-dash .c-tracklist-row > .c-track")?.declarations.get("white-space"), "nowrap", "a row never takes a second line");
});

test("the handle and the corner are hidden until the pointer is over their card or focus is in it", () => {
  assert.equal(ruleOf(".c-dash-size")?.declarations.get("opacity"), "0");
  assert.ok(ruleOf(".c-dash-size")?.selectors.some((selector) => selector.endsWith(".c-dash-grip")));
  assert.equal(ruleOf(".c-dash-item:is(:focus-within, [data-lifted]) > :is(.c-dash-grip, .c-dash-size)")?.declarations.get("opacity"), "1");
  assert.equal(ruleOf(".c-dash-item:hover > :is(.c-dash-grip, .c-dash-size)", "@media (hover: hover)")?.declarations.get("opacity"), "1");
  assert.equal(ruleOf(".c-dash-item > :is(.c-dash-grip, .c-dash-size)", "@media (hover: none)")?.declarations.get("opacity"), "1", "a touch screen has no hover");
});

test("the Grow that holds the grid is as tall as the grid, so the frame and the rail stay as long as the page", () => {
  const page = parseRules("page.css", readFileSync(new URL("page.css", styles), "utf8"));
  const rule = page.find((item) => item.selectors.some((selector) => selector.endsWith(".c-grow:has(> .c-dash-box)")));
  assert.ok(rule);
  assert.ok(rule.selectors.some((selector) => selector.endsWith(".c-grow > .c-dash-box")));
  assert.equal(rule.declarations.get("flex"), "1 0 auto");
});

test("the drop marker is our own, drawn where the drop will draw the card; the library's own marker is hidden", () => {
  assert.equal(ruleOf(".c-dash > [data-slot]")?.declarations.get("visibility"), "hidden");
  assert.equal(ruleOf(".c-dash-slot")?.declarations.get("pointer-events"), "none");
});
