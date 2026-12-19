import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// Every console page renders through one layout (ui/Page.tsx, R14): its header, a column of blocks and exactly one
// Grow, or one still Grow where nothing can grow. The UI gate checks the rendered pages at every route and state
// (pageLayout); this test holds the source to the same contract.

const root = new URL("../src/skins/console/", import.meta.url).pathname;
const views = readdirSync(root).filter((name) => name.endsWith(".tsx")).map((name) => ({ name, text: readFileSync(join(root, name), "utf8") }));
const tabs = readdirSync(join(root, "tabs")).filter((name) => name.endsWith(".tsx")).map((name) => ({ name, text: readFileSync(join(root, "tabs", name), "utf8") }));

test("a view that draws a page header draws it inside Page, and nothing else builds the page column", () => {
  for (const { name, text } of views) {
    if (text.includes("<PageHeader")) assert.match(text, /<Page[ >]/, `${name} renders through Page`);
    assert.doesNotMatch(text, /className="c-page"/, `${name} builds no page column by hand`);
  }
});

test("each world tab holds its Grow, and no view passes a fill of its own", () => {
  for (const { name, text } of tabs.filter((tab) => /export function \w+Tab\(/.test(tab.text))) assert.match(text, /<Grow[ >]/, `${name} has a Grow`);
  for (const { name, text } of [...views, ...tabs]) assert.doesNotMatch(text, /<(Card|Grid)\b[^>]*\sfill\b/, `${name} passes no fill`);
});
