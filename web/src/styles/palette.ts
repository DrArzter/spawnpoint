/**
 * The console's palette: a whole set of colour tokens, not one accent
 * (skins/console/styles/tokens.css). Iris is the default; each season sets its
 * own neutrals and one accent. The choice travels with the account
 * (`AppearancePreference.palette`) and is kept in this browser too, so the
 * panel paints it before the session answers.
 */

import { APPEARANCE_PALETTES, type AppearancePalette } from "../../../contract/access";

export const PALETTES = APPEARANCE_PALETTES;
export type Palette = AppearancePalette;

export const DEFAULT_PALETTE: Palette = "iris";

const STORAGE_KEY = "spawnpoint.palette";

export function isPalette(value: unknown): value is Palette {
  return typeof value === "string" && (PALETTES as readonly string[]).includes(value);
}

/** A `?palette=` on the address: it paints one visit, outranks the account, and is never kept. */
export function askedPalette(): Palette | null {
  try {
    const asked = new URLSearchParams(window.location.search).get("palette");
    return isPalette(asked) ? asked : null;
  } catch {
    return null;
  }
}

/** The palette this browser remembers from the last choice, else Iris. */
export function rememberedPalette(): Palette {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isPalette(stored) ? stored : DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

/** The palette to paint: a `?palette=` on the address wins, then the browser's choice, then Iris. */
export function getStoredPalette(): Palette {
  return askedPalette() ?? rememberedPalette();
}

export function persistPalette(palette: Palette): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, palette);
  } catch {
    // The palette still applies for this session when storage is blocked.
  }
}

/** Iris is the base tokens, so it carries no attribute; a season is `data-palette` on the root. */
export function applyPalette(root: HTMLElement, palette: Palette): void {
  if (palette === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = palette;
}
