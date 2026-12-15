import type { ModChange, ModChanges, ModCollection, ModCollectionEntry, ModCollectionItem } from "../api/contract";

/*
 * The demo's Workshop (ADR-0118 section 7): two invented collections as they are "now", and the snapshot the demo
 * preset's revision took a week ago. The comparison is the API's (lambdas/src/domain/mod-collection-changes.ts).
 */

const day = 86_400_000;
const at = (daysAgo: number) => new Date(Date.UTC(2026, 11, 15) - daysAgo * day).toISOString();
// Sizes as mods have them: a few kilobytes of Lua to a map of a gigabyte.
const SIZES = [96_000, 420_000, 1_850_000, 212_000_000, 485_000_000, 38_000_000, 96_000, 1_210_000_000, 640_000_000, 2_400_000];

// A picture drawn here, so the demo asks no other site for one: a tile in a colour taken from the item's id.
const picture = (id: string) => {
  const hue = Number(id.slice(-3)) * 47 % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 45%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 25%)"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="44" cy="20" r="9" fill="hsl(${hue} 70% 80%)" opacity=".55"/><path d="M0 50 22 30 38 44 50 36 64 48V64H0Z" fill="hsl(${hue} 30% 15%)" opacity=".7"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
const mod = (id: string, title: string, upload: string, daysAgo: number): ModCollectionEntry => ({
  id, title, upload, updated: at(daysAgo), image: picture(id), bytes: SIZES[Number(id.at(-1))]!,
});
// What a snapshot keeps of an item.
const kept = ({ id, title, upload, updated }: ModCollectionEntry): ModCollectionItem => ({ id, title, upload, updated });

const SURVIVORS_THEN = [
  mod("3100000101", "Better Sorting", "u101a", 40),
  mod("3100000102", "Common Sense", "u102a", 30),
  mod("3100000103", "Brita's Weapon Pack", "u103a", 21),
  mod("3100000104", "Arsenal(26) GunFighter", "u104a", 18),
  mod("3100000105", "Autotsar Trailers", "u105a", 60),
  mod("3100000106", "Fuel API", "u106a", 90),
  mod("3100000107", "Raven Creek map", "u107a", 120),
  mod("3100000108", "True Music", "u108a", 14),
];

/** The collections as the Workshop has them now; the survivors' one moved on since the snapshot. */
const COLLECTIONS: Readonly<Record<string, ModCollection>> = {
  "3100000001": {
    id: "3100000001", title: "Survivors' server mods", gone: ["3100000107"],
    items: [
      SURVIVORS_THEN[0]!,
      SURVIVORS_THEN[1]!,
      mod("3100000104", "Arsenal(26) GunFighter", "u104b", 2),
      mod("3100000103", "Brita's Weapon Pack", "u103b", 1),
      SURVIVORS_THEN[4]!,
      mod("3100000109", "Skill Recovery Journal", "u109a", 5),
      SURVIVORS_THEN[7]!,
    ],
  },
  "3100000002": {
    id: "3100000002", title: "Quiet countryside", gone: [],
    items: [mod("3100000201", "Better Sorting", "u201a", 40), mod("3100000202", "Grapeseed farming", "u202a", 12), mod("3100000203", "Lanterns", "u203a", 9)],
  },
};

/** What the demo preset's revision took when it was saved. */
export const DEMO_COLLECTION_SNAPSHOTS: Readonly<Record<string, Readonly<{ collection: string; title: string; items: readonly ModCollectionItem[] }>>> = {
  "zomboid/survivors": { collection: "3100000001", title: "Survivors' server mods", items: SURVIVORS_THEN.map(kept) },
};

/** The id a link or a bare id names, as the API reads it. */
export function demoWorkshopId(text: string): string | null {
  const trimmed = text.trim();
  if (/^\d{1,20}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const id = url.searchParams.get("id");
    return url.protocol === "https:" && url.hostname === "steamcommunity.com" && id !== null && /^\d{1,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function demoCollection(id: string): ModCollection | null {
  const found = COLLECTIONS[id];
  if (found === undefined) return null;
  // Gone items are not in the list the Workshop gives.
  return { ...found, items: found.items.filter((item) => !found.gone.includes(item.id)) };
}

export function demoModChanges(snapshot: Readonly<{ collection: string; title: string; items: readonly ModCollectionItem[] }>, now: Date): ModChanges {
  const live = demoCollection(snapshot.collection);
  const gone = new Set(COLLECTIONS[snapshot.collection]?.gone ?? []);
  const before = new Map(snapshot.items.map((item) => [item.id, item]));
  const after = new Map((live?.items ?? []).map((item) => [item.id, item]));
  const changes: ModChange[] = [];
  for (const item of live?.items ?? []) {
    const old = before.get(item.id);
    if (old === undefined) changes.push({ kind: "added", item });
    else if (old.upload !== item.upload) changes.push({ kind: "updated", before: old, after: item });
  }
  for (const item of snapshot.items) {
    if (after.has(item.id)) continue;
    changes.push(gone.has(item.id) || live === null ? { kind: "gone", item } : { kind: "removed", item });
  }
  const order = (items: readonly ModCollectionItem[], other: ReadonlyMap<string, ModCollectionItem>) => items.filter((item) => other.has(item.id)).map((item) => item.id).join();
  if (live !== null && order(snapshot.items, after) !== order(live.items, before)) changes.push({ kind: "reordered" });
  return { collection: { id: snapshot.collection, title: live?.title ?? snapshot.title }, checkedAt: now.toISOString(), changes };
}
