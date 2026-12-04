import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Icon, ICON_SIZES, type IconName } from "../src/icons.tsx";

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

type Box = { x0: number; y0: number; x1: number; y1: number };

// The bounds of a path's ink, tracking the current point for relative commands. A circular arc counts the extremes it sweeps,
// a curve its control points, so the box is never smaller than the ink.
function boundsOf(d: string): Box {
  const tokens = d.match(/[MmLlHhVvCcSsAaZz]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number) => { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); };
  let x = 0, y = 0, sx = 0, sy = 0, cmd = "", at = 0;
  const num = () => Number(tokens[at++]);
  while (at < tokens.length) {
    if (/[A-Za-z]/.test(tokens[at]!)) cmd = tokens[at++]!;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toLowerCase()) {
      case "z": x = sx; y = sy; continue;
      case "m": x = ox + num(); y = oy + num(); sx = x; sy = y; add(x, y); cmd = rel ? "l" : "L"; break;
      case "l": x = ox + num(); y = oy + num(); add(x, y); break;
      case "h": x = ox + num(); add(x, y); break;
      case "v": y = oy + num(); add(x, y); break;
      case "c": for (let i = 0; i < 2; i++) add(ox + num(), oy + num()); x = ox + num(); y = oy + num(); add(x, y); break;
      case "s": add(ox + num(), oy + num()); x = ox + num(); y = oy + num(); add(x, y); break;
      case "a": {
        const r = num(); num(); num(); const large = num(), sweep = num();
        const ex = ox + num(), ey = oy + num();
        const hx = (x - ex) / 2, hy = (y - ey) / 2;
        const rr = Math.max(r, Math.hypot(hx, hy));
        const k = Math.sqrt(Math.max(0, (rr * rr - hx * hx - hy * hy) / (hx * hx + hy * hy))) * (large === sweep ? -1 : 1);
        const cx = k * hy + (x + ex) / 2, cy = -k * hx + (y + ey) / 2;
        // The arc's extremes: its end and every quarter of the circle it sweeps through.
        const from = Math.atan2(y - cy, x - cx);
        let span = Math.atan2(ey - cy, ex - cx) - from;
        if (sweep === 1 && span < 0) span += 2 * Math.PI;
        if (sweep === 0 && span > 0) span -= 2 * Math.PI;
        for (let q = -8; q <= 8; q++) {
          const angle = (q * Math.PI) / 2;
          const along = (angle - from) / span;
          if (along > 0 && along < 1) add(cx + rr * Math.cos(angle), cy + rr * Math.sin(angle));
        }
        x = ex; y = ey;
        add(x, y);
        break;
      }
      default: throw new Error(`unknown command ${cmd} in ${d}`);
    }
  }
  return box;
}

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
