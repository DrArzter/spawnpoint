import type { Palette } from "../../../styles/palette";

/** The light `--c-accent` in styles/tokens.css: the iris a console draws until a colour is picked. The console-css test holds the two equal. */
export const IRIS = "#5b47d6";

/** Each palette's light `--c-accent` in styles/tokens.css, the colour the Profile well shows until one is picked. test/palettes.test.ts holds them equal. */
export const PALETTE_ACCENT: Readonly<Record<Palette, string>> = {
  iris: IRIS,
  autumn: "#a7191a",
  winter: "#0a6f86",
  spring: "#9a2f9e",
  summer: "#6b7000",
};
