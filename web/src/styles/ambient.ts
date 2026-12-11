/**
 * Whether the console's live signs move by themselves (A22, A23). The choice
 * travels with the account (`AppearancePreference.ambient`) and is kept in this
 * browser too, so the panel holds them still before the session answers.
 */

const STORAGE_KEY = "spawnpoint.ambient";

/** What this browser remembers from the last choice; on unless it was turned off. */
export function getStoredAmbient(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function persistAmbient(ambient: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, ambient ? "on" : "off");
  } catch {
    // The choice still applies for this session when storage is blocked.
  }
}

/** On is the default and carries no attribute; off is `data-ambient="off"` on the root. */
export function applyAmbient(root: HTMLElement, ambient: boolean): void {
  if (ambient) delete root.dataset.ambient;
  else root.dataset.ambient = "off";
}
