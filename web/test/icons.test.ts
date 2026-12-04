import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Icon, type IconName } from "../src/icons.tsx";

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
