import type { ModCollection, ModCollectionEntry } from "../../../contract/mod-collections.ts";
import { ModSourceUnavailable, type ModCollections } from "./mod-collections.ts";

/*
 * The Steam Workshop as a mod source (ADR-0118 section 7). Both calls are public and take no key:
 * GetCollectionDetails gives a collection's children in order, GetPublishedFileDetails gives each item's title,
 * newest upload (`hcontent_file`) and update time. A child that is itself a collection is read in its place, once.
 */
const API = "https://api.steampowered.com/ISteamRemoteStorage";
const BATCH = 100;
const MAX_ITEMS = 1000;
// Steam's `filetype` of a child that is a collection.
const COLLECTION = 2;

type Post = (url: string, form: Readonly<Record<string, string>>) => Promise<unknown>;
type Json = Readonly<Record<string, unknown>>;
const record = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null;
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];

export function steamWorkshopCollections(post: Post = postOnce): ModCollections {
  async function children(ids: readonly string[]): Promise<Map<string, Array<{ id: string; collection: boolean }> | null>> {
    const form: Record<string, string> = { collectioncount: String(ids.length) };
    ids.forEach((id, index) => { form[`publishedfileids[${index}]`] = id; });
    const details = list(record(record(await post(`${API}/GetCollectionDetails/v1/`, form))?.response)?.collectiondetails);
    const found = new Map<string, Array<{ id: string; collection: boolean }> | null>();
    for (const entry of details.map(record)) {
      if (entry === null || typeof entry.publishedfileid !== "string") continue;
      const kids = entry.result === 1 ? list(entry.children).map(record).filter((child) => child !== null && typeof child.publishedfileid === "string") : null;
      found.set(entry.publishedfileid, kids === null ? null : [...kids]
        .sort((left, right) => Number(left!.sortorder ?? 0) - Number(right!.sortorder ?? 0))
        .map((child) => ({ id: child!.publishedfileid as string, collection: child!.filetype === COLLECTION })));
    }
    return found;
  }

  async function details(ids: readonly string[]): Promise<Map<string, Json>> {
    const found = new Map<string, Json>();
    for (let start = 0; start < ids.length; start += BATCH) {
      const batch = ids.slice(start, start + BATCH);
      const form: Record<string, string> = { itemcount: String(batch.length) };
      batch.forEach((id, index) => { form[`publishedfileids[${index}]`] = id; });
      const files = list(record(record(await post(`${API}/GetPublishedFileDetails/v1/`, form))?.response)?.publishedfiledetails);
      for (const file of files.map(record)) if (file !== null && typeof file.publishedfileid === "string") found.set(file.publishedfileid, file);
    }
    return found;
  }

  return {
    async read(id) {
      const top = (await children([id])).get(id);
      if (top === undefined || top === null) return null;
      // Flatten nested collections in place; a collection met twice is read once.
      const seen = new Set([id]);
      const order: string[] = [];
      async function walk(kids: ReadonlyArray<{ id: string; collection: boolean }>): Promise<void> {
        for (const kid of kids) {
          if (kid.collection) {
            if (seen.has(kid.id)) continue;
            seen.add(kid.id);
            const nested = (await children([kid.id])).get(kid.id);
            if (nested) await walk(nested);
          } else if (!order.includes(kid.id)) {
            order.push(kid.id);
          }
          if (order.length > MAX_ITEMS) throw new ModSourceUnavailable("collection_too_large");
        }
      }
      await walk(top);
      const files = await details([id, ...order]);
      const items: ModCollectionEntry[] = [];
      const gone: string[] = [];
      for (const itemId of order) {
        const file = files.get(itemId);
        if (file === undefined || file.result !== 1 || file.banned === 1 || typeof file.hcontent_file !== "string") gone.push(itemId);
        else items.push({
          id: itemId, title: String(file.title ?? itemId), upload: file.hcontent_file, updated: new Date(Number(file.time_updated ?? 0) * 1000).toISOString(),
          image: typeof file.preview_url === "string" && file.preview_url.startsWith("https://") ? file.preview_url : null,
          bytes: Number.isSafeInteger(Number(file.file_size)) && Number(file.file_size) > 0 ? Number(file.file_size) : null,
        });
      }
      const own = files.get(id);
      return { id, title: typeof own?.title === "string" ? own.title : id, items, gone } satisfies ModCollection;
    },
  };
}

async function postOnce(url: string, form: Readonly<Record<string, string>>): Promise<unknown> {
  let reply: Response;
  try {
    reply = await fetch(url, { method: "POST", body: new URLSearchParams(form), signal: AbortSignal.timeout(8_000) });
  } catch {
    throw new ModSourceUnavailable("steam_unreachable");
  }
  if (!reply.ok) throw new ModSourceUnavailable(`steam_answered_${reply.status}`);
  return reply.json();
}
