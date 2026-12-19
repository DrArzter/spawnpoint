import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { shelfGames } from "../src/demo/data.ts";
import { GameGlyph } from "../src/skins/console/ui/GameGlyph.tsx";
import { boundsOf } from "./support/path-bounds.ts";

// Each game's mark lives in its module (server/games/<game>/game.json); the demo serves the same mark, the
// front door's shelf holds the demo's games and the modules the demo has no world of, the console draws whatever path the game supplies, and every mark is credited in one attribution file.
const games = ["factorio", "minecraft", "palworld", "valheim", "zomboid"];
const manifest = (id: string) => JSON.parse(readFileSync(new URL(`../../server/games/${id}/game.json`, import.meta.url), "utf8")) as { presentation: { mark: { icon: string; view_box: string; d: string } } };

test("game marks: every game module draws its own mark, and the demo serves that mark", () => {
  const demo = shelfGames();
  for (const id of games) {
    const mark = manifest(id).presentation.mark;
    assert.match(mark.d, /^[Mm]/, id);
    assert.deepEqual(demo.find((game) => game.id === id)?.presentation.mark, { viewBox: mark.view_box, d: mark.d }, id);
  }
});

test("game marks: GameGlyph draws the game's path in currentColor, and a game with no mark shows its letter", () => {
  const drawn = renderToStaticMarkup(createElement(GameGlyph, { game: { code: "FA", presentation: { tint: "amber", scene: null, mark: { viewBox: "0 0 512 512", d: "M0 0h1" } } } }));
  assert.match(drawn, /<svg fill="currentColor" viewBox="0 0 512 512"><path d="M0 0h1"><\/path><\/svg>/);
  assert.match(renderToStaticMarkup(createElement(GameGlyph, { game: { code: "PZ", presentation: { tint: null, scene: null } } })), /c-glyph-letter">P</);
});

test("game marks: one attribution file names every mark's icon, author and CC BY 3.0", () => {
  const credits = readFileSync(new URL("../../server/games/ICONS.md", import.meta.url), "utf8");
  assert.match(credits, /CC BY 3\.0/);
  for (const id of games) assert.ok(credits.includes(manifest(id).presentation.mark.icon), id);
});

test("game marks: each mark fills at least 60% of its view box on the longer side, so it reads at 16px", () => {
  for (const id of games) {
    const mark = manifest(id).presentation.mark;
    const [, , width, height] = mark.view_box.split(" ").map(Number);
    const box = boundsOf(mark.d);
    const fill = Math.max((box.x1 - box.x0) / width!, (box.y1 - box.y0) / height!);
    assert.ok(fill >= 0.6, `${id} fills ${(fill * 100).toFixed(0)}% of its view box`);
  }
});

test("game marks: the mark inside a game tile is on the icon scale (16, 20, 28), never a share of the tile", () => {
  const sheet = readFileSync(new URL("../src/skins/console/styles/identity.css", import.meta.url), "utf8");
  const sizes = [...sheet.matchAll(/--c-glyph-mark: (\d+)px;/g)].map((match) => Number(match[1]));
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 20, 28]);
  assert.match(sheet, /\.c-glyph svg \{[^}]*width: var\(--c-glyph-mark\);/);
  assert.doesNotMatch(sheet, /\.c-glyph svg \{[^}]*%/);
});
