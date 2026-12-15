import type { ModChange, ModCollection, ModCollectionItem } from "../../../contract/mod-collections.ts";

/*
 * What changed in a mod collection since a preset took its snapshot (ADR-0118 section 7). The collection has no
 * history, so the snapshot is the only record of what was taken: an id not in it was added, an id it holds that the
 * collection no longer names was removed, and a different upload id is a new upload of the item.
 */
export function modCollectionChanges(snapshot: readonly ModCollectionItem[], now: ModCollection): ModChange[] {
  const before = new Map(snapshot.map((item) => [item.id, item]));
  const after = new Map(now.items.map((item) => [item.id, item]));
  const gone = new Set(now.gone);
  const changes: ModChange[] = [];
  for (const item of now.items) {
    const old = before.get(item.id);
    if (old === undefined) changes.push({ kind: "added", item });
    else if (old.upload !== item.upload) changes.push({ kind: "updated", before: old, after: item });
  }
  for (const item of snapshot) {
    if (gone.has(item.id)) changes.push({ kind: "gone", item });
    else if (!after.has(item.id)) changes.push({ kind: "removed", item });
  }
  // The order of the items both lists hold; an added or removed item alone does not change it.
  const kept = (items: readonly ModCollectionItem[]) => items.filter((item) => before.has(item.id) && after.has(item.id)).map((item) => item.id);
  if (kept(snapshot).join() !== kept(now.items).join()) changes.push({ kind: "reordered" });
  return changes;
}

/** The collection id a link or a bare id names, or null. */
export function workshopId(text: string): string | null {
  const trimmed = text.trim();
  if (/^[0-9]{1,20}$/.test(trimmed)) return trimmed;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "steamcommunity.com") return null;
  const id = url.searchParams.get("id");
  return id !== null && /^[0-9]{1,20}$/.test(id) ? id : null;
}
