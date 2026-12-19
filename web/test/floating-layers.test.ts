import "./support/browser.ts";

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SnackbarProvider } from "../src/components/ui/Snackbar.tsx";
import { OWN_LINE_WEIGHT, TIP_REST_MS, TIP_WARM_MS, TipLayer, fittedWidth, focusShowsTip, isTipOnly, pointCost, samplePoints, tipDelay, tipDescribes, touchOutcome, whenStill } from "../src/components/ui/TipLayer.tsx";
import { Tooltip, noteTip, valueTip } from "../src/components/ui/Tooltip.tsx";
import { Menu } from "../src/skins/console/ui/Menu.tsx";
import { ToastProvider } from "../src/skins/console/ui/Toast.tsx";
import { skinEnabled } from "./support/skins.ts";

// Every floating layer (tip, menu, toast) is a manual popover shown through
// components/ui/layer.ts. A modal dialog is in the top layer, and only another
// top-layer element can sit above it. The UI gate proves the stacking in a
// browser (tools/ui-audit, states layers-*); this holds the markup and the
// one code path.

const root = new URL("../src/", import.meta.url).pathname;
const LAYER = "components/ui/layer.ts";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const sources = files(root).map((path) => ({ name: relative(root, path), text: readFileSync(path, "utf8") }));

// The opening tag a marker sits in: from the last "<tag" before it to the next line end.
function tagsWith(text: string, marker: RegExp): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(marker)) {
    const start = text.lastIndexOf("<", match.index);
    const end = text.indexOf("\n", match.index);
    found.push(text.slice(start, end < 0 ? undefined : end));
  }
  return found;
}

test("every layer the code draws is a manual popover and its file uses the shared mechanism", () => {
  const marker = /data-layer="(?:tip|menu|toast)"/g;
  let layers = 0;
  for (const { name, text } of sources) {
    const tags = tagsWith(text, marker);
    layers += tags.length;
    for (const tag of tags) assert.match(tag, /popover="manual"/, `${name}: ${tag.slice(0, 80)}`);
    if (tags.length > 0) assert.match(text, /from "(?:\.\.\/)+(?:components\/ui\/)?layer"|from "\.\/layer"/, `${name} does not import the layer mechanism`);
  }
  assert.ok(layers >= 6, `expected the tip, menu and toast layers of both skins, found ${layers}`);
});

test("a popover is always a marked layer, never light-dismiss, and only layer.ts opens one", () => {
  for (const { name, text } of sources) {
    if (name === LAYER) continue;
    assert.doesNotMatch(text, /popover="auto"/, `${name} uses a light-dismiss popover`);
    assert.doesNotMatch(text, /\.(?:show|hide)Popover\(/, `${name} calls the Popover API directly`);
    for (const tag of tagsWith(text, /popover="manual"/g)) assert.match(tag, /data-layer="(?:tip|menu|toast)"/, `${name}: popover without data-layer: ${tag.slice(0, 80)}`);
  }
});

test("the rendered layers carry the popover attribute", () => {
  assert.match(renderToStaticMarkup(createElement(SnackbarProvider, null, "page")), /<section[^>]*data-layer="toast"[^>]*popover="manual"/);
  assert.match(renderToStaticMarkup(createElement(ToastProvider, null, "page")), /data-layer="toast"[^>]*popover="manual"/);
  assert.match(renderToStaticMarkup(createElement(TipLayer)), /data-layer="tip"[^>]*popover="manual"/);
  const menu = createElement(Menu, { id: "m", label: "More", groups: [], open: false, anchor: { current: null }, onClose: () => undefined });
  assert.match(renderToStaticMarkup(menu), /data-layer="menu"[^>]*popover="manual"/);
  // The tooltip anchor is no layer: the one TipLayer draws every tip.
  assert.doesNotMatch(renderToStaticMarkup(createElement(Tooltip, { text: "Why" }, "x")), /data-layer/);
});

test("the layers' stylesheet owners keep no stacking of their own", () => {
  // A switched-off skin's sheet is not checked (ADR-0106).
  const terminal = skinEnabled("terminal") ? ["skins/terminal/terminal.css"] : [];
  for (const sheet of ["styles/components.css", "skins/console/styles/menu.css", "skins/console/styles/notify.css", ...terminal]) {
    const text = readFileSync(join(root, sheet), "utf8");
    for (const selector of [".tip ", ".menu ", ".snackbar-host ", ".c-menu ", ".c-toasts ", ".c-tip ", ".t-menu "]) {
      const at = text.indexOf(`${selector}{`);
      if (at < 0) continue;
      const block = text.slice(at, text.indexOf("}", at));
      assert.doesNotMatch(block, /z-index/, `${sheet}: ${selector}sets z-index`);
    }
  }
});

test("a tip shows on keyboard focus only, so a drawer's focus after a click shows none", () => {
  assert.equal(focusShowsTip(true), true);
  assert.equal(focusShowsTip(false), false);
});

test("a tip waits for its drawer to stop moving before it is placed", async () => {
  let land = () => {};
  const sliding = { playState: "running", finished: new Promise<void>((resolve) => { land = resolve; }) };
  const done = { playState: "finished", finished: new Promise<void>(() => {}) };
  let still = false;
  const waiting = whenStill([sliding, done]).then(() => { still = true; });
  await Promise.resolve();
  assert.equal(still, false);
  land();
  await waiting;
  assert.equal(still, true);
  await whenStill([]);
});

test("the tip layer hides on a press and reads focus through focus-visible", () => {
  const source = readFileSync(new URL("../src/components/ui/TipLayer.tsx", import.meta.url), "utf8");
  assert.match(source, /addEventListener\("pointerdown", press, true\)/);
  assert.match(source, /addEventListener\("focusin", focus\)/);
  assert.match(source, /:focus-visible/);
});

test("on a touch screen a tap toggles only a tip-only anchor's tip", () => {
  assert.equal(touchOutcome(true, false), "show");
  assert.equal(touchOutcome(true, true), "hide");
  assert.equal(touchOutcome(false, false), "hide");
});

test("a tip-only anchor is one that is no control and stands in none; the layer reads it, no anchor declares it", () => {
  const anchor = (control: boolean) => ({ closest: (selector: string) => (control && /button/.test(selector) ? ({} as Element) : null) });
  assert.equal(isTipOnly(anchor(false)), true);
  assert.equal(isTipOnly(anchor(true)), false);
  const sources = files(root).map((path) => readFileSync(path, "utf8")).join("\n");
  assert.doesNotMatch(sources, /data-tip-tap|tipTap/, "an anchor never says whether a tap shows its tip");
});

test("only a pointer waits for a tip, and only for the first one", () => {
  assert.equal(tipDelay("pointer", false), TIP_REST_MS);
  assert.equal(tipDelay("pointer", true), 0, "the next tip of a row opens at once");
  for (const cause of ["focus", "touch", "change"] as const) assert.equal(tipDelay(cause, false), 0, cause);
  assert.ok(TIP_REST_MS >= 250 && TIP_REST_MS <= 500, "long enough that a crossing pointer opens nothing, short enough to feel direct");
  assert.ok(TIP_WARM_MS > 0);
});

test("a tip that only shows its anchor's name does not describe the anchor with it again", () => {
  assert.equal(tipDescribes("Refresh", "Refresh"), false);
  assert.equal(tipDescribes("Refresh ", " Refresh"), false);
  assert.equal(tipDescribes("Your role cannot wipe.", "Wipe"), true);
  assert.equal(tipDescribes("Copy", null), true);
});

test("the tip layer shows a tip that changes under the pointer, so Copy says Copied in place", () => {
  const source = readFileSync(new URL("../src/components/ui/TipLayer.tsx", import.meta.url), "utf8");
  assert.match(source, /attributeFilter: \["data-tip"\]/);
});

test("one tooltip layer serves every surface, and a skin gives only its look", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<TipLayer look=\{tipLook\(skin\.id, consoleSurface\)\} \/>/);
  const layers = files(root).filter((path) => /<TipLayer\b/.test(readFileSync(path, "utf8")));
  assert.deepEqual(layers.map((path) => relative(root, path)), ["App.tsx"]);
  assert.match(renderToStaticMarkup(createElement(TipLayer, { look: { className: "c-tip c-popover" } })), /class="c-tip c-popover" data-layer="tip" id="tip"/);
  // The wrapper is only an anchor now: no tip of its own, no behaviour of its own.
  const wrapped = renderToStaticMarkup(createElement(Tooltip, { text: "Why", side: "bottom" }, "x"));
  assert.match(wrapped, /<span class="tip-anchor" data-tip="Why" data-tip-side="bottom" tabindex="0">x<\/span>/);
});

test("a tip reads the page under it on a fixed grid inside its place", () => {
  const points = samplePoints({ left: 0, top: 0, width: 60, height: 40 });
  assert.equal(points.length, 15);
  assert.deepEqual(points[0], { x: 10, y: 10 });
  assert.deepEqual(points.at(-1), { x: 50, y: 30 });
  assert.ok(points.every(({ x, y }) => x > 0 && x < 60 && y > 0 && y < 40));
});

test("covering the anchor's own line costs more than covering any other words", () => {
  assert.equal(pointCost(false, true, false), 0);
  assert.equal(pointCost(true, false, false), 1);
  assert.equal(pointCost(true, true, false), OWN_LINE_WEIGHT);
  assert.ok(OWN_LINE_WEIGHT > 1);
  // Leaving the anchor's card costs even on empty page.
  assert.equal(pointCost(false, false, true), 1);
  assert.equal(pointCost(true, false, true), 2);
});

/** The tag a `title=` at `at` belongs to: walk back over braces to the `<` that opens it. */
export function tagOfAttribute(text: string, at: number): string {
  let depth = 0;
  for (let index = at - 1; index >= 0; index -= 1) {
    const char = text[index];
    if (char === "}") depth += 1;
    else if (char === "{") depth -= 1;
    else if (char === "<" && depth === 0) return /^[\w.-]+/.exec(text.slice(index + 1))?.[0] ?? "";
  }
  return "";
}

test("the scan names the element an attribute sits on, past props that hold markup", () => {
  const text = `<Card actions={<a href="x" />} title="a" /><span title="b" />`;
  assert.equal(tagOfAttribute(text, text.indexOf("title=")), "Card");
  assert.equal(tagOfAttribute(text, text.lastIndexOf("title=")), "span");
});

test("no element carries the browser's own title: it would draw a second tip beside the layer's", () => {
  const found: string[] = [];
  for (const path of files(root).filter((name) => name.endsWith(".tsx"))) {
    const text = readFileSync(path, "utf8");
    for (const match of text.matchAll(/\stitle=[{"]/g)) {
      const tag = tagOfAttribute(text, match.index);
      // An intrinsic element is lowercase; a component's `title` prop is its own.
      if (/^[a-z]/.test(tag)) found.push(`${relative(root, path)}:${text.slice(0, match.index).split("\n").length} <${tag}>`);
    }
  }
  assert.deepEqual(found, [], "use data-tip for words shown always, data-cut for a value its box may cut");
});

test("a tip whose words wrap hugs its widest line; one that fits keeps its width", () => {
  // A 300px box, content edge at 289: lines end at 240 and 262, so 27px of blank band goes.
  assert.equal(fittedWidth(300, 289, [240, 262]), 273);
  assert.equal(fittedWidth(300, 289, [289]), 300);
  assert.equal(fittedWidth(300, 289, []), 300);
});

// The tooltip rule set (components/ui/Tooltip.tsx). A control carries its own tip; anything else takes its anchor
// from a helper, so whether it is a tab stop is decided once and not by each screen.
test("a note's anchor is a tab stop unless a control holds it; a value's anchor never is; no words, no anchor", () => {
  assert.deepEqual(noteTip("Granted"), { "data-tip": "Granted", tabIndex: 0 });
  assert.deepEqual(noteTip("Granted", true), { "data-tip": "Granted" });
  assert.deepEqual(valueTip("2026-01-01 10:00"), { "data-tip": "2026-01-01 10:00" });
  for (const none of [undefined, null, ""]) {
    assert.deepEqual(noteTip(none), {});
    assert.deepEqual(valueTip(none), {});
  }
});

test("in the console only a control writes data-tip itself, and no screen hand-builds a tooltip's tab stop", () => {
  const CONTROLS = new Set(["button", "a", "label", "input", "TextInput"]);
  const broken: string[] = [];
  for (const { name, text } of sources.filter((source) => source.name.startsWith("skins/console/"))) {
    for (const match of text.matchAll(/data-tip=/g)) {
      const tag = text.slice(text.lastIndexOf("<", match.index), match.index);
      const element = /^<(\w+)/.exec(tag)?.[1] ?? "";
      // The panel grip is the ARIA window splitter, a focusable separator with keys of its own; a list option is chosen by its list.
      if (!CONTROLS.has(element) && !tag.includes("aria-orientation") && !tag.includes("role=\"option\"")) broken.push(`${name}: <${element} data-tip>`);
    }
    if (/focusable tooltip trigger/.test(text)) broken.push(`${name}: a hand-built tab stop for a tip`);
  }
  assert.deepEqual(broken, [], "use noteTip (a definition, a reason, a mark's label) or valueTip (the whole of a short value)");
});

test("a tip opens above its anchor, below in the bars at the top, and beside an item of a menu or a list", () => {
  const read = (path: string) => readFileSync(new URL(`../src/skins/console/ui/${path}`, import.meta.url), "utf8");
  assert.match(read("PageHeader.tsx"), /className="c-page-header"[^>]*data-tip-side="bottom"/);
  assert.match(read("Frame.tsx"), /className="c-topbar"[^>]*data-tip-side="bottom"/);
  assert.match(read("Menu.tsx"), /className="c-menu c-popover"[^>]*data-tip-side="left"/);
  assert.match(read("Choice.tsx"), /className="c-choice-pop c-popover"[^>]*data-tip-side="left"/);
  const sides = sources.filter((source) => source.name.startsWith("skins/console/") && /data-tip-side=/.test(source.text)).map((source) => source.name);
  assert.deepEqual(sides.sort(), ["skins/console/ui/Choice.tsx", "skins/console/ui/Frame.tsx", "skins/console/ui/Menu.tsx", "skins/console/ui/PageHeader.tsx"], "a screen never picks a side of its own");
});
