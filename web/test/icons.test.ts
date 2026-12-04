import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Icon, ICON_SIZES, type IconName } from "../src/icons.tsx";
import { boundsOf } from "./support/path-bounds.ts";

// One drawn family (ADR-0115): every id has a stroke path, every id is used, and Icon sets the stroke once.
const sheet = readFileSync(new URL("../src/icons.tsx", import.meta.url), "utf8");
const ids = [...sheet.slice(sheet.indexOf("const paths = {"), sheet.indexOf("} satisfies")).matchAll(/^  ([a-z_0-9]+): \{ d: "/gm)].map((match) => match[1]!);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) && !path.endsWith("/icons.tsx") ? [readFileSync(path, "utf8")] : [];
  });
}

test("icons: every id draws a path, and Icon renders a stroke with no fill", () => {
  assert.ok(ids.length > 50);
  for (const id of ids) {
    const drawn = renderToStaticMarkup(createElement(Icon, { name: id as IconName }));
    assert.match(drawn, /<svg[^>]*fill="none"[^>]*stroke="currentColor"[^>]*stroke-linecap="square"[^>]*stroke-linejoin="miter"[^>]*stroke-width="1.5"/, id);
    assert.match(drawn, /<path d="[Mm]/, id);
  }
});

test("icons: every id is used somewhere in web/src, so no dead glyph is kept", () => {
  const code = sources(new URL("../src/", import.meta.url).pathname).join("\n");
  const unused = ids.filter((id) => !code.includes(`"${id}"`) && !code.includes(`'${id}'`));
  assert.deepEqual(unused, []);
});

test("icons: no Material glyph is left (they were filled shapes)", () => {
  assert.doesNotMatch(sheet, /Material Design/);
  assert.doesNotMatch(sheet, /fill="currentColor" focusable/);
});

test("icons: every glyph, solid parts included, stays inside the 24px box and is centred on it", () => {
  const glyphs = [...sheet.slice(sheet.indexOf("const paths = {"), sheet.indexOf("} satisfies")).matchAll(/^  ([a-z_0-9]+): \{ d: "([^"]*)"(?:, solid: "([^"]*)")? \},$/gm)];
  assert.equal(glyphs.length, ids.length);
  for (const [, id, d, solid] of glyphs) {
    const parts = [d, solid].filter((part): part is string => Boolean(part)).map(boundsOf);
    const box = parts.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
    assert.ok(box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 24 && box.y1 <= 24, `${id} draws outside the box: ${JSON.stringify(box)}`);
    assert.ok(Math.abs((box.x0 + box.x1) / 2 - 12) <= 1.25 && Math.abs((box.y0 + box.y1) / 2 - 12) <= 1.25, `${id} is off the centre: ${JSON.stringify(box)}`);
  }
});

test("icons: Icon takes only the sizes of the scale", () => {
  assert.deepEqual([...ICON_SIZES], [16, 18, 20, 28]);
  const code = sources(new URL("../src/", import.meta.url).pathname).join("\n");
  const off = [...code.matchAll(/<Icon [^>]*size=\{(\d+)\}/g)].map((match) => Number(match[1])).filter((size) => !(ICON_SIZES as readonly number[]).includes(size));
  assert.deepEqual(off, []);
});

test("icons: settings is a cog (a closed toothed outline with a hole), never the sun of light_mode", () => {
  const settings = sheet.match(/^  settings: \{ d: "([^"]+)"/m)?.[1] ?? "";
  const light = sheet.match(/^  light_mode: \{ d: "([^"]+)"/m)?.[1] ?? "";
  assert.notEqual(settings, light);
  assert.match(settings.split("M")[1] ?? "", /z$/, "its outer outline is closed");
  assert.equal((settings.match(/M/g) ?? []).length, 2, "an outline and a hole");
});
