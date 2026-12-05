import "./support/browser.ts";

import assert from "node:assert/strict";
import { test } from "node:test";

import { readFileSync } from "node:fs";

import { CONSOLE_HOME_HASH, readRoute, routeHash } from "../src/routing.ts";

// The game home (C+A) is the worlds page as an overview: its own address,
// read back as the worlds page, so a skin without one still draws its list.

function at(hash: string) {
  window.location.hash = hash;
  return readRoute();
}

test("#/home/<game> is the worlds page as the game's overview", () => {
  const route = at("#/home/minecraft");
  assert.equal(route.page, "worlds");
  assert.equal(route.gameId, "minecraft");
  assert.equal(route.worldId, null);
  assert.equal(route.worldsView, "overview");
  assert.equal(routeHash(route), "#/home/minecraft", "the overview writes its own address back");
});

test("every other worlds address is the list, and a world's page is never the overview", () => {
  assert.equal(at("#/worlds/minecraft").worldsView, "list");
  assert.equal(at("#/overview/minecraft").worldsView, "list");
  assert.equal(at("#/releases/minecraft").worldsView, "list");
  assert.equal(routeHash({ page: "worlds", accessTab: "users", gameId: "minecraft", worldId: null }), "#/worlds/minecraft", "a link that names no view means the list");
  assert.equal(routeHash({ page: "worlds", accessTab: "users", gameId: "minecraft", worldId: "survival", worldsView: "overview" }), "#/worlds/minecraft/survival", "opening a world from the overview leaves it");
  assert.equal(routeHash({ page: "worlds", accessTab: "users", gameId: null, worldId: null, worldsView: "overview" }), "#/home");
});

test("an empty address is Home, and so is the one every way into the console writes", () => {
  for (const hash of ["", "#/", CONSOLE_HOME_HASH]) {
    const route = at(hash);
    assert.equal(route.page, "worlds", hash);
    assert.equal(route.worldsView, "overview", hash);
    assert.equal(route.gameId, null, hash);
  }
  assert.equal(routeHash(at("")), CONSOLE_HOME_HASH);
});

// Every way in: a restored session, a sign-in, the front door, the join and
// email screens, the login query, the demo link and the brand marks.
const ENTRIES = [
  "src/App.tsx",
  "src/screens/LandingScreen.tsx",
  "src/screens/JoinScreen.tsx",
  "src/screens/EmailActionScreen.tsx",
  "src/api/live/auth.ts",
  "src/demo/flag.ts",
  "src/skins/console/ui/Frame.tsx",
  "src/skins/terminal/Shell.tsx",
];

test("no way into the console names the Worlds list instead of Home", () => {
  for (const file of ENTRIES) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /["'`]#\/(?:worlds|overview)["'`]/, file);
    assert.doesNotMatch(source, /\?demo#\/worlds/, file);
  }
});

test("a bare #/home is the root Home: the worlds overview with no game, and every way in lands there", () => {
  const route = at("#/home");
  assert.equal(route.page, "worlds");
  assert.equal(route.worldsView, "overview");
  assert.equal(route.gameId, null, "the root Home keeps no game");
  assert.equal(routeHash(route), CONSOLE_HOME_HASH);
  assert.equal(at("#/").gameId, null, "the bare root is the root Home too");
});
