import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { action } from "../src/core/actions.ts";
import { pageGame } from "../src/skins/console/Shell.tsx";
import { Banner } from "../src/skins/console/ui/Banner.tsx";
import { Empty } from "../src/skins/console/ui/Empty.tsx";
import { tintClass } from "../src/skins/console/ui/GameGlyph.tsx";
import { SidePanel } from "../src/skins/console/ui/SidePanel.tsx";

// A game's identity on the pages and surfaces of that game: its tint and its own mark, never a status.

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const noop = () => undefined;
const mark = { viewBox: "0 0 512 512", d: "M0 0h512v512H0z" };
const game = { code: "mc", displayName: "Minecraft", presentation: { tint: "teal", scene: null, mark } };
const plain = { code: "xx", displayName: "Other", presentation: { tint: "plum", scene: null, mark: null } };

test("tintClass: a tint the console knows hands its colour on; any other is the neutral one", () => {
  assert.equal(tintClass("teal"), "c-tinted c-tinted-teal");
  assert.equal(tintClass("plum"), "c-tinted");
  assert.equal(tintClass(null), "c-tinted");
});

test("pageGame: a game's Home, Worlds, a world and Releases stand on its ground; the root Home, Access, Profile and Settings on none", () => {
  for (const hash of ["#/home/mc", "#/worlds/mc", "#/worlds/mc/survival/metrics", "#/releases/mc"]) assert.equal(pageGame(hash), "mc", hash);
  for (const hash of ["", "#/", "#/home", "#/access/users", "#/access/users/requests/x", "#/profile", "#/settings/appearance"]) assert.equal(pageGame(hash), null, hash);
});

test("Banner: a named card with the game's tint, its mark as decoration, its figures as equal cells, a linked one opening from its whole cell, and a foot", () => {
  const figures = [{ id: "worlds", label: "Worlds", value: 5 }, { id: "online", label: "Online", value: 2, href: "#/worlds/mc" }];
  const idle = html(createElement(Banner, { game, label: "Worlds by state", figures, foot: "bar" }));
  assert.match(idle, /^<section aria-label="Worlds by state" class="c-card c-card-panel c-banner c-tinted c-tinted-teal"/);
  assert.match(idle, /<span aria-hidden="true" class="c-banner-rule"><\/span>/);
  assert.match(idle, /<span aria-hidden="true" class="c-banner-mark" data-layer="glyph"><svg fill="currentColor" viewBox="0 0 512 512">/, "the mark is hidden decoration the gate lets lie under the content");
  assert.match(idle, /<dl class="c-banner-figures"><div class="c-banner-figure"><dt>Worlds<\/dt><dd>5<\/dd><\/div><div class="c-banner-figure c-banner-link"><dt><a href="#\/worlds\/mc">Online<\/a><\/dt><dd>2<\/dd><\/div><\/dl><div class="c-banner-foot">bar<\/div>/);
  assert.doesNotMatch(idle, /c-banner-live/);
  assert.match(html(createElement(Banner, { game, label: "Worlds by state", figures, live: true })), /c-banner c-tinted c-tinted-teal c-banner-live"/);
  assert.doesNotMatch(html(createElement(Banner, { game, label: "Worlds by state", figures })), /c-banner-foot/, "no foot, no row for it");
  const unmarked = html(createElement(Banner, { game: plain, label: "Worlds by state", figures }));
  assert.match(unmarked, /class="c-card c-card-panel c-banner c-tinted"/);
  assert.doesNotMatch(unmarked, /c-banner-mark/, "a game with no mark has no picture");
  const sheet = readFileSync(new URL("../src/skins/console/styles/banner.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-banner-link dt a::after \{\s*position: absolute;\s*inset: 0;/, "the link covers its cell");
});

test("SidePanel: a panel about a game wears its tint, names the game by its mark before the title and keeps the mark as its picture", () => {
  const panel = html(createElement(SidePanel, { title: "Create world", cancel: action("sheet.close", "Cancel", noop), game }, "form"));
  assert.match(panel, /class="c-panel c-tinted c-tinted-teal"/);
  assert.match(panel, /<span aria-label="Minecraft" class="c-panel-mark" role="img" data-tip="Minecraft" tabindex="0"><span aria-hidden="true" class="c-glyph c-glyph-md c-glyph-tint-teal">.*?<\/span><\/span><h2 [^>]*>Create world<\/h2>/);
  assert.match(panel, /<div class="c-dialog-body">form<span aria-hidden="true" class="c-panel-picture" data-layer="glyph">/);
  const bare = html(createElement(SidePanel, { title: "Notifications", cancel: action("sheet.close", "Cancel", noop) }, "list"));
  assert.match(bare, /class="c-panel"/);
  assert.doesNotMatch(bare, /c-panel-mark|c-panel-picture|c-tinted/, "a panel about no game is plain");
  assert.doesNotMatch(html(createElement(SidePanel, { title: "Create world", cancel: action("sheet.close", "Cancel", noop), game: plain }, "form")), /c-panel-picture/);
});

test("Empty: a game's empty list frames the game's own mark in its tint; a failure keeps its own icon", () => {
  const empty = html(createElement(Empty, { icon: "public", title: "No worlds", game }));
  assert.match(empty, /<span aria-hidden="true" class="c-empty-icon c-empty-game c-tinted c-tinted-teal"><svg fill="currentColor" height="28" viewBox="0 0 512 512" width="28">/);
  assert.match(html(createElement(Empty, { icon: "public", title: "No worlds", game, size: "sm" })), /height="20"/);
  assert.doesNotMatch(html(createElement(Empty, { icon: "error", title: "Could not load", game, tone: "error" })), /c-empty-game/);
  assert.doesNotMatch(html(createElement(Empty, { icon: "public", title: "No worlds", game: plain })), /c-empty-game/, "a game with no mark keeps the icon");
  assert.doesNotMatch(html(createElement(Empty, { icon: "public", title: "No worlds" })), /c-empty-game|c-tinted/);
});
