import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { IconText } from "../src/skins/console/ui/IconText.tsx";

// A small icon beside a secondary fact is one primitive (R5): the icon, then the words, in one inline group.
test("IconText: the icon and its words in one group, the words cut by their own ellipsis", () => {
  const drawn = renderToStaticMarkup(createElement(IconText, { icon: "group" }, "3"));
  assert.match(drawn, /^<span class="c-icontext"><svg[^>]*>.*<\/svg><span class="c-icontext-text">3<\/span><\/span>$/);
  assert.equal(renderToStaticMarkup(createElement(IconText, null, "Taylor")), '<span class="c-icontext"><span class="c-icontext-text">Taylor</span></span>');
});

test("IconText: the drop onto the text's centreline is written once, as a token", () => {
  const sheet = readFileSync(new URL("../src/skins/console/styles/icontext.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-icontext > svg \{[^}]*translate: 0 var\(--c-icon-drop\);/);
  const sheets = ["list.css", "identity.css", "frame.css"].map((name) => readFileSync(new URL(`../src/skins/console/styles/${name}`, import.meta.url), "utf8")).join("\n");
  assert.doesNotMatch(sheets, /\.c-(listitem-players|listitem-account|person-detail|refreshed-text)[^{]*\{[^}]*align-items/, "no place keeps its own alignment rule");
});
