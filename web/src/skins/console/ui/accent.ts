import type { Palette } from "../../../styles/palette";

/** The light `--c-accent` in styles/tokens.css: the iris a console draws until a colour is picked. The console-css test holds the two equal. */
export const IRIS = "#5747e0";

/** Each palette's light `--c-accent` in styles/tokens.css, the colour the Profile well shows until one is picked. test/palettes.test.ts holds them equal. */
export const PALETTE_ACCENT: Readonly<Record<Palette, string>> = {
  iris: IRIS,
  autumn: "#a7191a",
  winter: "#0a6f86",
  spring: "#9a2f9e",
  summer: "#6b7000",
};

/** Each palette's light ground, surface and accent in styles/tokens.css: the preview a palette option shows. test/palettes.test.ts holds them equal. */
export const PALETTE_PREVIEW: Readonly<Record<Palette, readonly [string, string, string]>> = {
  iris: ["#efede8", "#fbfaf7", IRIS],
  autumn: ["#ecebe7", "#fafaf8", PALETTE_ACCENT.autumn],
  winter: ["#edf0f3", "#fafbfc", PALETTE_ACCENT.winter],
  spring: ["#f2eef0", "#fcfafb", PALETTE_ACCENT.spring],
  summer: ["#f1f0e8", "#fcfbf6", PALETTE_ACCENT.summer],
};
