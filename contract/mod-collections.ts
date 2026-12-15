// A preset that follows a mod collection (ADR-0118 section 7). A collection has no history of its own, so a preset
// keeps a snapshot of it, and a check compares the collection as it is now with that snapshot.

/** One item of a collection, in the collection's order. */
export type ModCollectionItem = Readonly<{
  id: string;
  title: string;
  /** The id of the item's newest upload: it changes with each upload, so it is the item's version here. */
  upload: string;
  /** When the item was last updated (ISO 8601). */
  updated: string;
}>;

export type ModCollection = Readonly<{
  id: string;
  title: string;
  items: readonly ModCollectionItem[];
  /** Items the collection names that the source no longer gives (removed, hidden or banned): their ids. */
  gone: readonly string[];
}>;

/** One difference between a preset's snapshot and the collection now. */
export type ModChange =
  | Readonly<{ kind: "added"; item: ModCollectionItem }>
  | Readonly<{ kind: "removed"; item: ModCollectionItem }>
  | Readonly<{ kind: "updated"; before: ModCollectionItem; after: ModCollectionItem }>
  | Readonly<{ kind: "gone"; item: ModCollectionItem }>
  | Readonly<{ kind: "reordered" }>;

/** What GET /games/{gameId}/presets/{presetId}/mod-changes sends. */
export type ModChanges = Readonly<{
  collection: Readonly<{ id: string; title: string }>;
  /** When the source was read (ISO 8601). */
  checkedAt: string;
  changes: readonly ModChange[];
}>;
