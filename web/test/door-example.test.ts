import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DoorExample } from "../src/skins/console/DoorExample.tsx";

// Step 7: the sign-in pages' band is the console's own example, drawn with its primitives and marked as example.

test("the door's example: marked as example data, a world's state as a status mark, the games by their marks, an inbox that fills", () => {
  const markup = renderToStaticMarkup(createElement(DoorExample));
  assert.match(markup, /<span class="c-chip"[^>]*>(?:<[^>]+>)*Example data/, "marked as example");
  assert.match(markup, /class="c-status[^"]*"/, "the lifecycle is a console status mark");
  assert.match(markup, /Not created/, "it starts cold");
  for (const game of ["Minecraft", "Factorio", "Project Zomboid"]) assert.match(markup, new RegExp(`class="c-game-name-text">${game}<`), game);
  assert.match(markup, /<div class="c-grow" data-layout="grow"><section[^>]*>(?:(?!<\/section>).)*aria-label="Notifications"/s, "the inbox is the example's Grow");
  assert.doesNotMatch(markup, /[$€£]|\bUSD\b/, "no invented figures");
});
