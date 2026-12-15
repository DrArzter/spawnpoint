import type { ModChanges, ModCollectionItem } from "../../../contract/mod-collections.ts";
import { modCollectionChanges, workshopId } from "../domain/mod-collection-changes.ts";
import type { PresetForm } from "./preset-form.ts";
import type { ModCollections } from "./mod-collections.ts";

/*
 * The mods of a preset that follows a collection (ADR-0118 section 7). When a revision is saved, the API reads the
 * collection and writes its snapshot into the spec; a check reads it again and compares.
 */

export type CollectionSources = Readonly<Record<string, ModCollections>>;

type Json = Readonly<Record<string, unknown>>;
const record = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null;

/** The spec with each collection field's link turned into its id and the collection's snapshot, or what is wrong. */
export async function withCollectionSnapshots(form: PresetForm, spec: unknown, sources: CollectionSources): Promise<{ spec: unknown } | { problem: string }> {
  let next = record(spec);
  for (const field of form.fields) {
    if (field.kind !== "collection") continue;
    const [object] = field.path.split(".") as [string];
    const given = record(next?.[object])?.collection;
    if (given === undefined) continue;
    const id = typeof given === "string" ? workshopId(given) : null;
    if (id === null) return { problem: `spec.${field.path}: not a collection link or id` };
    const source = field.source === undefined ? undefined : sources[field.source];
    if (source === undefined) return { problem: `spec.${field.path}: its source is not available` };
    const collection = await source.read(id);
    if (collection === null) return { problem: `spec.${field.path}: no such collection` };
    if (collection.items.length === 0) return { problem: `spec.${field.path}: the collection has no item` };
    // The snapshot keeps what a check compares; a picture or a size is only for looking at.
    const items = collection.items.map(({ id: item, title, upload, updated }) => ({ id: item, title, upload, updated }));
    next = { ...next, [object]: { collection: id, title: collection.title, items } };
  }
  return { spec: next ?? spec };
}

/** What changed in each collection a preset revision follows; null when it follows none. */
export async function presetModChanges(form: PresetForm, spec: unknown, sources: CollectionSources, now: Date): Promise<ModChanges | null> {
  const field = form.fields.find((candidate) => candidate.kind === "collection");
  if (field === undefined || field.source === undefined) return null;
  const mods = record(record(spec)?.[field.path.split(".")[0]!]);
  if (mods === null || typeof mods.collection !== "string" || !Array.isArray(mods.items)) return null;
  const source = sources[field.source];
  if (source === undefined) return null;
  const collection = await source.read(mods.collection);
  const snapshot = mods.items as readonly ModCollectionItem[];
  const title = collection?.title ?? (typeof mods.title === "string" ? mods.title : mods.collection);
  const changes = collection === null
    ? snapshot.map((item) => ({ kind: "gone" as const, item }))
    : modCollectionChanges(snapshot, collection);
  return { collection: { id: mods.collection, title }, checkedAt: now.toISOString(), changes };
}
