import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PALETTE_ACCENT } from "../src/skins/console/ui/accent.ts";
import { applyAmbient } from "../src/styles/ambient.ts";
import { applyPalette, askedPalette, DEFAULT_PALETTE, getStoredPalette, isPalette, PALETTES, rememberedPalette } from "../src/styles/palette.ts";

/*
 * Every console palette, read from tokens.css as the cascade resolves it, held
 * to the rules in web/DESIGN.md: text pairs 4.5:1, the accent as a line 3:1,
 * the accent at least 25° of OKLCH hue from every status and game tint, and a
 * dark ground that is not near-black. The thresholds are Cosmo's (work/agree/palettes).
 */

const sheet = readFileSync(new URL("../src/skins/console/styles/tokens.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const at = sheet.indexOf(`${selector} {`);
  if (at === -1) return {};
  const body = sheet.slice(sheet.indexOf("{", at) + 1, sheet.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/(--c-[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!.slice(4), match[2]!.trim()]));
}

const BASE = 'html:is([data-skin="console"], [data-door])';
type Theme = "light" | "dark";

// Base light, then base dark, then the palette's own light block, then its dark block: the cascade's order.
function tokens(palette: string, theme: Theme): Record<string, string> {
  const own = palette === DEFAULT_PALETTE ? {} : block(`${BASE}[data-palette="${palette}"]`);
  const ownDark = palette === DEFAULT_PALETTE ? {} : block(`${BASE}[data-palette="${palette}"]:where([data-theme="dark"])`);
  return { ...block(BASE), ...(theme === "dark" ? block(`${BASE}[data-theme="dark"]`) : {}), ...own, ...(theme === "dark" ? ownDark : {}) };
}

const channels = (hex: string) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(linear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};
function oklch(hex: string): Readonly<{ L: number; H: number }> {
  const [r, g, b] = channels(hex).map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, H: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}
const hueGap = (a: string, b: string) => {
  const gap = Math.abs(oklch(a).H - oklch(b).H) % 360;
  return gap > 180 ? 360 - gap : gap;
};

const TEXT = [["ink", "bg"], ["ink-2", "bg"], ["ink-3", "surface"], ["accent-text", "surface"], ["accent-ink", "accent"], ["band-ink-2", "band"], ["ok", "surface"], ["warn", "surface"], ["err", "surface"], ["busy", "surface"], ["off", "surface"], ["err-ink", "err"]] as const;
const LINE = [["accent", "surface"], ["accent", "bg"]] as const;
const NOT_THE_ACCENT = ["ok", "warn", "err", "busy", "tint-teal", "tint-amber", "tint-rose", "tint-sky", "tint-leaf"] as const;
const HUE_MIN = 25;

/*
 * Allowances the owner holds, not the builder. Autumn's crimson is the owner's
 * approved colour from the vessel; red is where the error and Zomboid's rose
 * live, so it sits under 25° from them. The status keeps its icon and word.
 * Pending the owner's confirmation (report 4.2; work/agree/palettes/README.md).
 */
const HUE_ALLOWED: Readonly<Record<string, readonly string[]>> = { "autumn light": ["err", "tint-rose"], "autumn dark": ["tint-rose"] };

for (const palette of PALETTES) for (const theme of ["light", "dark"] as const) {
  test(`palette ${palette}, ${theme}: text 4.5:1, the accent as a line 3:1, and the accent apart from every status and game`, () => {
    const t = tokens(palette, theme);
    for (const [ink, ground] of TEXT) assert.ok(contrast(t[ink]!, t[ground]!) >= 4.5, `${ink} on ${ground}: ${contrast(t[ink]!, t[ground]!).toFixed(2)}`);
    for (const [line, ground] of LINE) assert.ok(contrast(t[line]!, t[ground]!) >= 3, `${line} on ${ground}: ${contrast(t[line]!, t[ground]!).toFixed(2)}`);
    const allowed = HUE_ALLOWED[`${palette} ${theme}`] ?? [];
    for (const other of NOT_THE_ACCENT) {
      if (allowed.includes(other)) continue;
      assert.ok(hueGap(t.accent!, t[other]!) >= HUE_MIN, `accent ${t.accent} against ${other} ${t[other]}: ${hueGap(t.accent!, t[other]!).toFixed(0)}°`);
    }
    if (theme === "dark") {
      assert.ok(oklch(t.bg!).L >= 0.21, `dark bg L ${oklch(t.bg!).L.toFixed(3)}`);
      assert.ok(oklch(t.surface!).L >= 0.25, `dark surface L ${oklch(t.surface!).L.toFixed(3)}`);
    }
  });
}

for (const palette of PALETTES) for (const theme of ["light", "dark"] as const) {
  test(`palette ${palette}, ${theme}: each of the six person colours carries its initials at 4.5:1 and is no status tone`, () => {
    const t = tokens(palette, theme);
    for (let hue = 1; hue <= 6; hue += 1) {
      const colour = t[`person-${hue}`]!;
      assert.ok(contrast(t["person-ink"]!, colour) >= 4.5, `person-${hue}: ${contrast(t["person-ink"]!, colour).toFixed(2)}`);
      for (const status of ["ok", "warn", "err"] as const) assert.notEqual(colour.toLowerCase(), t[status]!.toLowerCase(), `person-${hue} is not ${status}`);
    }
  });
}

test("every allowance names a pair that is really under the line, so none outlives its reason", () => {
  for (const [key, others] of Object.entries(HUE_ALLOWED)) {
    const [palette, theme] = key.split(" ") as [string, Theme];
    const t = tokens(palette, theme);
    for (const other of others) assert.ok(hueGap(t.accent!, t[other]!) < HUE_MIN, `${key} ${other} no longer needs an allowance`);
  }
});

test("each season has a light and a dark block; the Profile well shows each palette's own light accent", () => {
  for (const palette of PALETTES) {
    if (palette === DEFAULT_PALETTE) continue;
    assert.ok(Object.keys(block(`${BASE}[data-palette="${palette}"]`)).length > 10, `${palette} light`);
    assert.ok(Object.keys(block(`${BASE}[data-palette="${palette}"]:where([data-theme="dark"])`)).length > 10, `${palette} dark`);
  }
  for (const palette of PALETTES) assert.equal(PALETTE_ACCENT[palette], tokens(palette, "light").accent!.toLowerCase(), palette);
  // Each palette's preview in Profile, in light and dark, is that palette's own ground, surface and accent.
  for (const palette of PALETTES) {
    for (const theme of ["light", "dark"] as const) {
      const own = tokens(palette, theme);
      const preview = block(`${BASE} .c-choice-preview${theme === "dark" ? '[data-theme="dark"]' : ""}[data-palette="${palette}"]`);
      assert.deepEqual([preview["preview-ground"], preview["preview-surface"], preview["preview-accent"]], [own.bg, own.surface, own.accent], `${palette} ${theme} preview`);
    }
  }
});

test("a dark palette block weighs no more than the chosen-accent rule, and that rule comes last, so a picked colour wins in both themes", () => {
  assert.doesNotMatch(sheet, /\[data-palette="[a-z]+"\]\[data-theme="dark"\]/, "a dark palette block is written with :where");
  assert.ok(sheet.lastIndexOf("[data-palette=") < sheet.indexOf('[data-accent="chosen"]'));
});

test("a ?palette= paints one visit and outranks the remembered choice, but is never what is remembered", () => {
  const location = window.location as { search: string };
  const before = location.search;
  try {
    localStorage.setItem("spawnpoint.palette", "autumn");
    location.search = "?demo&palette=winter";
    assert.equal(askedPalette(), "winter");
    assert.equal(getStoredPalette(), "winter");
    assert.equal(rememberedPalette(), "autumn", "the demo account starts from what was chosen, not from the address");
    location.search = "?demo&palette=sepia";
    assert.equal(askedPalette(), null);
    assert.equal(getStoredPalette(), "autumn");
  } finally {
    location.search = before;
    localStorage.removeItem("spawnpoint.palette");
  }
});

test("the palette module: Iris carries no attribute, a season is data-palette, and only known names pass", () => {
  const root = { dataset: {} as Record<string, string | undefined> } as unknown as HTMLElement;
  applyPalette(root, "winter");
  assert.equal(root.dataset.palette, "winter");
  applyPalette(root, "iris");
  assert.equal(root.dataset.palette, undefined);
  assert.deepEqual([...PALETTES], ["iris", "autumn", "winter", "spring", "summer"]);
  for (const name of ["default", "Autumn", "", null, 3]) assert.equal(isPalette(name), false, String(name));
});

test("ambient motion: on carries no attribute, off is data-ambient, and off holds a live card's rule still", () => {
  const root = { dataset: {} as Record<string, string | undefined> } as unknown as HTMLElement;
  applyAmbient(root, false);
  assert.equal(root.dataset.ambient, "off");
  applyAmbient(root, true);
  assert.equal(root.dataset.ambient, undefined);
  const card = readFileSync(new URL("../src/skins/console/styles/card.css", import.meta.url), "utf8");
  assert.match(card, /\[data-ambient="off"\] \.c-card\[data-live\] > \.c-card-head::after \{[^}]*animation: none;/);
});
