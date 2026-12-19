import "./support/browser.ts";

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { shelfGames } from "../src/demo/data.ts";
import { en } from "../src/i18n/en.ts";
import { BuildChain, Evening, Rules, Shelf, Ways } from "../src/screens/LandingParts.tsx";

// The front door's landing: a place for games with friends. Its pictures say only what is true today.

const modules = new URL("../../server/games/", import.meta.url);
const shipped = readdirSync(modules).filter((name) => existsSync(new URL(`${name}/game.json`, modules)));
const manifest = (id: string) => JSON.parse(readFileSync(new URL(`${id}/game.json`, modules), "utf8")) as { code: string; display_name: string };

test("the shelf shows every game module Spawnpoint ships, by its own name and code, and the headline counts them", () => {
  const shelf = shelfGames();
  assert.deepEqual(shelf.map((game) => game.id).sort(), [...shipped].sort());
  for (const game of shelf) assert.deepEqual({ code: game.code, name: game.displayName }, { code: manifest(game.id).code, name: manifest(game.id).display_name }, game.id);
  assert.equal(shelf.length, 5, "the headline says five");
  assert.match(en["landing.gamesTitle"] as string, /^Five games/);
  const markup = renderToStaticMarkup(createElement(Shelf, { games: shelf, labelledBy: "games" }));
  assert.equal(markup.match(/<li class="landing-game /g)?.length, 5);
  for (const game of shelf) assert.match(markup, new RegExp(`class="landing-game-name">${game.displayName}<`), game.id);
  assert.match(markup, /landing-tint-teal.*landing-tint-amber.*landing-tint-rose.*landing-tint-neutral/s, "each game under its own tint, a game with none under the neutral one");
  assert.equal(markup.match(/class="landing-game-letter"/g)?.length, 2, "a game with no mark of its own shows its letter");
});

test("the evening is one ordered list of five beats on a rail that is lit only while the server runs", () => {
  const markup = renderToStaticMarkup(createElement(Evening));
  assert.match(markup, /^<ol aria-label="One evening" class="landing-evening">/);
  assert.deepEqual([...markup.matchAll(/data-beat="(\w+)"/g)].map((match) => match[1]), ["asks", "wakes", "join", "leaves", "sleeps"]);
  assert.deepEqual([...markup.matchAll(/<li class="landing-beat( landing-beat-lit)?"/g)].map((match) => match[1] !== undefined), [false, true, true, true, false]);
  assert.deepEqual([...markup.matchAll(/class="landing-beat-cost">([^<]+)</g)].map((match) => match[1]), ["Storage only", "Server on", "Storage only"]);
  assert.doesNotMatch(markup, /<button|<a /, "a picture holds no control");
  assert.doesNotMatch(markup.replace(/<svg.*?<\/svg>/gs, ""), /\d|[$€£]/, "no invented figure");
});

test("the ways to ask name the bot's command and the agent's tool as the code does", () => {
  const markup = renderToStaticMarkup(createElement(Ways, { labelledBy: "ways" }));
  assert.deepEqual([...markup.matchAll(/data-way="(\w+)"/g)].map((match) => match[1]), ["panel", "telegram", "agent"]);
  assert.match(readFileSync(new URL("../../lambdas/src/bot/bot.ts", import.meta.url), "utf8"), /bot\.command\("server_start"/);
  assert.match(markup, />\/server_start</);
  assert.match(markup, />start_world</);
  assert.doesNotMatch(markup, /<button|<a /, "what a person presses is drawn, never a control");
});

test("the build chain and the rules are lists named by their headline", () => {
  const chain = renderToStaticMarkup(createElement(BuildChain, { labelledBy: "build" }));
  assert.match(chain, /^<ol aria-labelledby="build"/);
  assert.deepEqual([...chain.matchAll(/class="landing-step-name">([^<]+)</g)].map((match) => match[1]), ["Preset", "Release", "Client pack"]);
  const rules = renderToStaticMarkup(createElement(Rules, { labelledBy: "rules" }));
  assert.equal(rules.match(/<li class="landing-rule">/g)?.length, 3);
});

test("the landing keeps both ways in, and its sheet moves only where motion is welcome", () => {
  const screen = readFileSync(new URL("../src/screens/LandingScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /openSignIn\("sign-in"\)/, "Sign in stays in the bar");
  assert.equal(screen.match(/href=\{demoUrl\(\)\}/g)?.length, 3, "the demo link in the hero (either session state) and at the close");
  assert.equal(screen.match(/<h1>/g)?.length, 1);
  const sheet = readFileSync(new URL("../src/styles/landing.css", import.meta.url), "utf8");
  const still = sheet.slice(0, sheet.indexOf("@media (prefers-reduced-motion: no-preference)"));
  assert.doesNotMatch(still.slice(still.indexOf(".landing {")), /\banimation(-name)?:/, "every landing animation sits under prefers-reduced-motion: no-preference");
  assert.doesNotMatch(sheet, /#[0-9a-f]{3,8}\b|rgb\(|url\(/i, "no raw colour and no image file: tokens and drawings only");
});
