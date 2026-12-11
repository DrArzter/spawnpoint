/**
 * How the console looks for one person. Kept here rather than in the browser
 * because a phone and a laptop should agree, and because the panel is not the
 * only surface that may want to know.
 */

import { APPEARANCE_PALETTES, type AppearancePalette, type AppearancePreference } from "../../../contract/access.ts";

export type { AppearancePreference };

const THEMES = ["light", "dark", "system"] as const;
const KEYS = new Set(["theme", "accent", "palette", "ambient"]);

/** The shipped blue. A stored value equal to this is a choice, not an absence. */
export const DEFAULT_ACCENT = "#1a73e8";

/** The console's default palette; a stored preference from before palettes has none and reads as this. */
export const DEFAULT_PALETTE: AppearancePalette = "iris";

export function defaultAppearance(): AppearancePreference {
  return { theme: "system", accent: DEFAULT_ACCENT, palette: DEFAULT_PALETTE, ambient: true };
}

/**
 * Accepts a full preference; `palette` may be absent (a record stored before
 * palettes, or an older panel) and then reads as Iris, but an unknown palette
 * is refused. `ambient` may be absent too and then reads as on. Contrast is not checked here: the panel derives readable tokens
 * from any hue, so the stored value is what the person picked rather than what
 * survived a ratio.
 */
export function validateAppearance(value: unknown): AppearancePreference | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !KEYS.has(key))) return null;
  if (!THEMES.includes(input.theme as (typeof THEMES)[number])) return null;
  if (typeof input.accent !== "string" || !/^#[0-9a-fA-F]{6}$/.test(input.accent)) return null;
  if (input.palette !== undefined && !APPEARANCE_PALETTES.includes(input.palette as AppearancePalette)) return null;
  if (input.ambient !== undefined && typeof input.ambient !== "boolean") return null;
  return {
    theme: input.theme as AppearancePreference["theme"],
    accent: input.accent.toLowerCase(),
    palette: (input.palette as AppearancePalette | undefined) ?? DEFAULT_PALETTE,
    ambient: input.ambient !== false,
  };
}
