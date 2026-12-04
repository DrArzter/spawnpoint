import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { IRIS } from "../src/skins/console/ui/accent.ts";
import { MOTION } from "../src/skins/console/ui/motion.ts";
import { cssRuleTests, rulesOf, sheetsIn, sourceTexts } from "./support/css.ts";

// The console skin's sheets keep the rules in support/css.ts and the ones its
// spec adds (skin-spec section 1.6, 7, R13): times, easings and colours live
// only in tokens.css, and the timers in motion.ts equal their tokens.

const root = new URL("../src/", import.meta.url).pathname;
const styles = join(root, "skins/console/styles");
const sheets = sheetsIn(styles, ["index.css"]);

cssRuleTests("console sheets", {
  rules: rulesOf(sheets),
  code: sourceTexts(join(root, "skins/console"), /\.tsx?$/).join("\n"),
  prefix: "c-",
  scope: 'html[data-skin="console"]',
  widened: { sheet: "tokens.css", scope: 'html:is([data-skin="console"], [data-door])' },
  mayHoldLiterals: (rule) => rule.sheet === "tokens.css",
});

test("the timers in motion.ts equal their tokens", () => {
  const tokens = readFileSync(join(styles, "tokens.css"), "utf8");
  for (const [name, ms] of Object.entries(MOTION)) {
    const match = tokens.match(new RegExp(`${name}:\\s*([\\d.]+)(ms|s);`));
    assert.ok(match, `${name} is a token`);
    assert.equal(Number(match[1]) * (match[2] === "s" ? 1000 : 1), ms, name);
  }
  const timers = sourceTexts(join(root, "skins/console"), /\.tsx?$/).filter((text) => /set(Timeout|Interval)\([^,]+,\s*\d/.test(text));
  assert.equal(timers.length, 0, "a console timer reads its length from motion.ts");
});

test("the bars that hold still through a view change are their own layers, above the page, with no animation (A1n)", () => {
  const rules = rulesOf(sheets);
  const ruleFor = (selector: string) => rules.filter((rule) => rule.selectors.some((s) => s.endsWith(selector)));
  for (const bar of ["c-topbar", "c-bottom"]) {
    assert.ok(ruleFor(`.${bar}`).some((rule) => rule.declarations.get("view-transition-name") === bar), `.${bar} names its layer`);
    assert.ok(ruleFor(`::view-transition-group(${bar})`).some((rule) => rule.declarations.get("z-index") === "1"), `${bar} is above the page`);
    assert.ok(ruleFor(`::view-transition-new(${bar})`).some((rule) => rule.declarations.get("animation") === "none"), `${bar} does not animate`);
    assert.ok(ruleFor(`::view-transition-old(${bar})`).some((rule) => rule.declarations.get("display") === "none"), `${bar} shows no old snapshot`);
  }
  // A tab switch keeps the header still (A3): it is named only for page and pane switches.
  const head = rules.filter((rule) => rule.declarations.get("view-transition-name") === "c-head").flatMap((rule) => rule.selectors);
  assert.ok(head.length > 0);
  for (const selector of head) assert.match(selector, /\[data-transition="(page|pane)"\]/, selector);
});

test("a hover state applies only where a pointer can hover, so a tap leaves no grey behind", () => {
  const loose = rulesOf(sheets)
    .filter((rule) => rule.selectors.some((selector) => selector.includes(":hover")) && !rule.context.includes("(hover: hover)"))
    .map((rule) => `${rule.sheet}:${rule.line} ${rule.selectors.join(", ")}`);
  assert.deepEqual(loose, []);
  // Keyboard focus keeps its look on every device: no :focus-visible rule sits behind the hover query.
  const hidden = rulesOf(sheets).filter((rule) => rule.context.includes("(hover: hover)") && rule.selectors.some((selector) => selector.includes(":focus-visible")));
  assert.deepEqual(hidden.map((rule) => `${rule.sheet}:${rule.line}`), []);
});

test("the Profile accent well's default equals the iris token", () => {
  const tokens = sheets.find((sheet) => sheet.name === "tokens.css")!.text;
  assert.equal(tokens.match(/--c-accent:\s*(#[0-9A-Fa-f]{6})/)?.[1]?.toLowerCase(), IRIS);
});

test("three font weights, read from tokens: no raw weight outside tokens.css, in font-weight or the font shorthand (ADR-0115)", () => {
  const raw = rulesOf(sheets)
    .filter((rule) => rule.sheet !== "tokens.css")
    .flatMap((rule) => [...rule.declarations]
      .filter(([property, value]) => (property === "font-weight" && !value.startsWith("var(--c-fw-")) || (property === "font" && /(^|\s)(\d{3}|bold|bolder|lighter)(\s|$)/.test(value)))
      .map(([property, value]) => `${rule.sheet}:${rule.line} ${property}: ${value}`));
  assert.deepEqual(raw, []);
  const tokens = sheets.find((sheet) => sheet.name === "tokens.css")!.text;
  const weights = [...tokens.matchAll(/--c-fw-[a-z]+:\s*(\d+);/g)].map((match) => match[1]);
  assert.deepEqual(weights, ["400", "500", "600"]);
});

test("one radius family and no pill: no 999px, no 50% and no raw length in a radius (ADR-0115)", () => {
  const round = rulesOf(sheets)
    .filter((rule) => rule.sheet !== "tokens.css")
    .flatMap((rule) => [...rule.declarations]
      .filter(([property, value]) => property.includes("radius") && /999px|50%|\d+px/.test(value))
      .map(([property, value]) => `${rule.sheet}:${rule.line} ${property}: ${value}`));
  assert.deepEqual(round, []);
  const tokens = sheets.find((sheet) => sheet.name === "tokens.css")!.text;
  assert.doesNotMatch(tokens, /999px|--c-r-pill/);
});

test("an empty state fills its card body and centres its content, across and down (owner rule)", () => {
  const card = readFileSync(join(styles, "card.css"), "utf8");
  assert.match(card, /\.c-card-body:has\(> \.c-empty, > \* > \.c-empty, > \* > \.c-table-empty, > \.c-tracklist-box\[data-preview\]\) \{\s*display: flex;\s*flex-direction: column;\s*\}/);
  const page = readFileSync(join(styles, "page.css"), "utf8");
  assert.match(page, /\.c-grow \.c-tracklist-box\[data-preview\] \{\s*flex: 1 1 0;\s*overflow: hidden;\s*contain: size;/, "in a Grow a preview's height comes from its cell");
  const empty = readFileSync(join(styles, "empty.css"), "utf8");
  assert.match(empty, /\.c-empty \{\s*display: flex;\s*flex: 1 1 auto;\s*flex-direction: column;\s*align-items: center;\s*justify-content: center;/);
});

test("a table header reads in one case and face: a sort button keeps the uppercase label, and only number cells are mono (Cosmo 1)", () => {
  const table = readFileSync(join(styles, "table.css"), "utf8");
  assert.match(table, /\.c-sort \{[^}]*letter-spacing: inherit;[^}]*text-transform: inherit;/);
  const base = readFileSync(join(styles, "base.css"), "utf8");
  assert.match(base, /\.c-table td\.c-col-num\) \{\s*font-family: var\(--c-font-mono\);/);
  assert.doesNotMatch(base, /\.c-table \.c-col-num\)/, "a header cell of a number column stays in the text face");
});

test("a card head keeps its title and actions on one row on a phone, and wraps only when they do not fit (Cosmo 2)", () => {
  const card = readFileSync(join(styles, "card.css"), "utf8");
  assert.doesNotMatch(card, /\.c-card-actions \{\s*flex-basis: 100%;/);
  assert.match(card, /@media \(max-width: 1023px\) \{\s*html\[data-skin="console"\] \.c-card-head \{\s*flex-wrap: wrap;/);
});

test("the phone game picker shows the mark alone, never a name cut short (Cosmo 7)", () => {
  const scope = readFileSync(join(styles, "scope.css"), "utf8");
  assert.match(scope, /@media \(max-width: 599px\) \{\s*html\[data-skin="console"\] \.c-scope-pick \.c-scope-name \{\s*display: none;/);
});

test("a Choice fills its row on a phone, its segments sharing the width; settings rows are ruled edge to edge (Cosmo 1 and 2)", () => {
  const choice = readFileSync(join(styles, "choice.css"), "utf8");
  assert.match(choice, /@media \(max-width: 599px\) \{\s*html\[data-skin="console"\] \.c-choice,\s*html\[data-skin="console"\] \.c-choice-trigger \{\s*width: 100%;/);
  assert.match(choice, /\.c-choice > \.c-segmented > \.c-segment \{\s*flex: 1 1 0;/);
  assert.match(choice, /\.c-choice-swatch > i \{[^}]*background: var\(--c-preview-ground\);/, "a preview's colours come from tokens.css");
  const profile = readFileSync(join(styles, "profile.css"), "utf8");
  assert.match(profile, /\.c-profile-setting \{[^}]*padding: 12px var\(--c-card-x\);/, "the row keeps the card's inset inside a flush body");
});

test("one sheet gives a page its height (R14): no fill rule outside page.css", () => {
  // The page structure: the frame under the bar, a split page, the page column, a tab panel and its Settle, the Grow.
  const structure = /\.c-(body|main|split|split-pane|lcol|page|tabpanel|settle|settle-body|grow)(?![\w-])|\[data-(fill|still)\]/;
  const fill = new Set(["flex", "flex-grow", "flex-basis", "height", "min-height", "grid-template-rows", "grid-auto-rows"]);
  const outside = rulesOf(sheets)
    .filter((rule) => rule.sheet !== "page.css")
    .flatMap((rule) => {
      const found: string[] = [];
      for (const [property, value] of rule.declarations) {
        // A viewport-tall minimum is a fill rule wherever it is; the boot screen is no page.
        if (property === "min-height" && /\d(s|d|l)?vh\b/.test(value) && rule.sheet !== "boot.css") found.push(`${rule.sheet}:${rule.line} ${property}: ${value}`);
        else if (fill.has(property) && rule.selectors.some((selector) => structure.test(selector.replace(/\.c-page-[\w-]+/g, "")))) found.push(`${rule.sheet}:${rule.line} ${rule.selectors.join(", ")} { ${property} }`);
      }
      return found;
    });
  assert.deepEqual(outside, []);
  assert.doesNotMatch(sheets.map((sheet) => sheet.text).join("\n"), /\[data-fill\]/, "the per-card fill marker is retired");
});
