import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Button } from "../src/components/ui/Button.tsx";

// Review item 2 (pass 7): the front door's worded button has no icon (S3), and a refused one follows the refused rule.

test("front door Button: words only; a refused one keeps focus (aria-disabled, not disabled), says why in a tooltip, and runs nothing", () => {
  let ran = 0;
  const refused = renderToStaticMarkup(createElement(Button, { disabled: true, reason: "This deployment offers no way to sign in from a browser.", onClick: () => { ran += 1; }, variant: "filled" }, "Sign in"));
  assert.match(refused, /<button aria-disabled="true" class="btn btn-filled" type="button">Sign in<\/button>/, "focusable, words only");
  assert.doesNotMatch(refused, /\sdisabled=""/, "no native disabled, so a keyboard reaches it and its reason");
  assert.doesNotMatch(refused, /<svg/, "no icon before the word");
  assert.doesNotMatch(refused, /title=/, "the reason is the front door's tooltip, not the browser's title");
  assert.match(refused, /tip-anchor/, "wrapped in the tooltip that holds its reason");
  assert.equal(ran, 0);
  const busy = renderToStaticMarkup(createElement(Button, { loading: true }, "Sign in"));
  assert.match(busy, /aria-busy="true"[^>]*disabled=""/, "a busy button takes no second press");
  const plain = renderToStaticMarkup(createElement(Button, { variant: "filled" }, "Sign in"));
  assert.match(plain, /^<button class="btn btn-filled" type="button">Sign in<\/button>$/);
});
