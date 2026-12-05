import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";


// Step 7: the front door wears the console's tokens (data-door), so a palette, theme or accent reaches it too.

test("the front door wears data-door and the console's mark, so its examples draw as console primitives; the console wears its skin and no door", () => {
  const source = readFileSync(new URL("../src/skins/index.ts", import.meta.url), "utf8");
  const wear = source.slice(source.indexOf("export function wearOnDocument"), source.indexOf("\n}\n", source.indexOf("export function wearOnDocument")));
  assert.match(wear, /if \(worn\) \{\s*root\.dataset\.skin = id;\s*delete root\.dataset\.door;\s*\} else \{\s*root\.dataset\.skin = "console";\s*root\.dataset\.door = "";/);
});

test("the console's tokens apply to the front door, and the front door's names read them", () => {
  const consoleTokens = readFileSync(new URL("../src/skins/console/styles/tokens.css", import.meta.url), "utf8");
  assert.match(consoleTokens, /^html:is\(\[data-skin="console"\], \[data-door\]\) \{/m);
  const door = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  assert.doesNotMatch(door, /#1a73e8|Roboto|Google Sans/i, "no Material colour or face is left");
  assert.doesNotMatch(door, /--(?:canvas|surface|ink|primary|outline|error|radius-card|font-ui):/, "no Material alias is defined: the front door reads --c-* itself");
  for (const sheet of ["base.css", "components.css", "landing.css", "shell.css"]) {
    const css = readFileSync(new URL(`../src/styles/${sheet}`, import.meta.url), "utf8");
    assert.doesNotMatch(css, /var\(--(?:canvas|surface|ink|primary|on-primary|outline|error|warning|success|info|radius|font-ui|font-title|font-mono)[\w-]*[,)]/, `${sheet} reads no Material alias`);
  }
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page, /1a73e8/i, "the favicon is the iris tile");
  assert.match(page, /theme-color" content="#EFEDE8"/);
});

test("the front door's sheets use the console's one radius family: no raw border-radius but 0 and the scrollbar thumb (review item 3)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../src/styles/", import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".css"))) {
    const css = readFileSync(new URL(file, dir), "utf8");
    for (const match of css.matchAll(/border-radius:\s*([^;]+);/g)) {
      const value = match[1]!.trim();
      if (value === "0" || /^var\(--c-r[\w-]*\)$/.test(value)) continue;
      // The scrollbar thumb is a browser part, not a control.
      if (file === "base.css" && value === "999px" && /scrollbar-thumb[^}]*$/.test(css.slice(0, match.index))) continue;
      assert.fail(`${file}: border-radius ${value}`);
    }
  }
});

test("no component writes its own radius inline: every corner comes from the sheets' one radius family (review item 1, pass 8)", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = new URL("../src/", import.meta.url).pathname;
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".tsx") ? [path] : [];
  });
  for (const file of walk(root)) assert.doesNotMatch(readFileSync(file, "utf8"), /borderRadius/, file);
});
