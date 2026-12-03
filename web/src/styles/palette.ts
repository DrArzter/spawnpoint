/**
 * The console's palette: a whole set of colour tokens, not one accent. The
 * default is the iris set; Autumn is taken from the "Autumn" vessel's hull,
 * stripes and water. A proof of concept: the choice stays in this browser and
 * does not travel with the account yet.
 */

export const PALETTES = ["default", "autumn"] as const;
export type Palette = (typeof PALETTES)[number];

const STORAGE_KEY = "spawnpoint.palette";

const isPalette = (value: string | null): value is Palette => value !== null && (PALETTES as readonly string[]).includes(value);

/** The palette to paint: a `?palette=` on the address wins, then the browser's choice. */
export function getStoredPalette(): Palette {
  try {
    const asked = new URLSearchParams(window.location.search).get("palette");
    if (isPalette(asked)) return asked;
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isPalette(stored) ? stored : "default";
  } catch {
    return "default";
  }
}

export function persistPalette(palette: Palette): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, palette);
  } catch {
    // The palette still applies for this session when storage is blocked.
  }
}

export function applyPalette(root: HTMLElement, palette: Palette): void {
  if (palette === "default") delete root.dataset.palette;
  else root.dataset.palette = palette;
}
