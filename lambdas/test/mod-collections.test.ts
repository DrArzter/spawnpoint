import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModCollection, ModCollectionItem } from "../../contract/mod-collections.ts";
import type { Identity } from "../src/access/domain.ts";
import { findGameModule } from "../src/control-plane/game-modules.ts";
import type { PanelPreset } from "../src/control-plane/panel-presets.ts";
import type { PanelPresetPorts } from "../src/control-plane/s3-panel-presets.ts";
import { steamWorkshopCollections } from "../src/control-plane/steam-workshop-port.ts";
import { modCollectionChanges, workshopId } from "../src/domain/mod-collection-changes.ts";
import { presetsFeature } from "../src/handlers/api/presets.ts";

const item = (id: string, upload = `u-${id}`): ModCollectionItem => ({ id, title: `Mod ${id}`, upload, updated: "2026-12-01T00:00:00.000Z" });
// An item as the source gives it now; a snapshot keeps only the item.
const entry = (live: ModCollectionItem) => ({ ...live, image: null, bytes: null });
const collection = (items: readonly ModCollectionItem[], gone: readonly string[] = []): ModCollection => ({ id: "900", title: "Our mods", items: items.map((entry) => ({ ...entry, image: null, bytes: null })), gone });

test("a collection's changes are read against the preset's own snapshot, not against Steam's history", () => {
  const snapshot = [item("1"), item("2"), item("3"), item("4")];
  assert.deepEqual(modCollectionChanges(snapshot, collection(snapshot)), [], "the same list is no change");
  const now = collection([item("2"), item("1", "u-new"), item("5")], ["4"]);
  assert.deepEqual(modCollectionChanges(snapshot, now), [
    { kind: "updated", before: item("1"), after: entry(item("1", "u-new")) },
    { kind: "added", item: entry(item("5")) },
    { kind: "removed", item: item("3") },
    { kind: "gone", item: item("4") },
    { kind: "reordered" },
  ]);
  // An item added or removed alone does not count as a new order.
  assert.deepEqual(modCollectionChanges(snapshot, collection([item("1"), item("2"), item("9"), item("3"), item("4")])), [{ kind: "added", item: entry(item("9")) }]);
});

test("a collection is named by its link or its id, and only on steamcommunity.com", () => {
  assert.equal(workshopId("https://steamcommunity.com/sharedfiles/filedetails/?id=2729452307"), "2729452307");
  assert.equal(workshopId(" 2729452307 "), "2729452307");
  assert.equal(workshopId("https://steamcommunity.com.evil.test/sharedfiles/filedetails/?id=1"), null);
  assert.equal(workshopId("http://steamcommunity.com/sharedfiles/filedetails/?id=1"), null);
  assert.equal(workshopId("our mods"), null);
});

// Steam as the two public calls answer it.
function steam(collections: Readonly<Record<string, ReadonlyArray<{ id: string; filetype?: number }>>>, files: Readonly<Record<string, Readonly<Record<string, unknown>>>>) {
  const calls: string[] = [];
  const post = async (url: string, form: Readonly<Record<string, string>>) => {
    const ids = Object.entries(form).filter(([key]) => key.startsWith("publishedfileids")).map(([, id]) => id);
    calls.push(`${url.split("/").at(-3)} ${ids.join(",")}`);
    if (url.includes("GetCollectionDetails")) {
      return { response: { collectiondetails: ids.map((id) => collections[id]
        ? { publishedfileid: id, result: 1, children: collections[id]!.map((child, index) => ({ publishedfileid: child.id, sortorder: index, filetype: child.filetype ?? 0 })) }
        : { publishedfileid: id, result: 9 }) } };
    }
    return { response: { publishedfiledetails: ids.map((id) => ({ publishedfileid: id, ...(files[id] ?? { result: 9 }) })) } };
  };
  return { post, calls };
}

const file = (title: string, upload: string) => ({ result: 1, title, hcontent_file: upload, time_updated: 1_765_000_000, preview_url: "https://images.example.test/p.jpg", file_size: "2048" });

test("the Workshop adapter keeps the collection's order, reads a nested collection in its place once, and names gone items", async () => {
  const { post } = steam(
    { "900": [{ id: "2" }, { id: "910", filetype: 2 }, { id: "1" }, { id: "910", filetype: 2 }], "910": [{ id: "3" }, { id: "2" }] },
    { "900": { result: 1, title: "Our mods" }, "1": file("One", "a"), "2": file("Two", "b"), "3": { result: 1, banned: 1, title: "Three" } },
  );
  const read = await steamWorkshopCollections(post).read("900");
  assert.deepEqual(read?.items.map((entry) => entry.id), ["2", "1"]);
  assert.deepEqual(read?.gone, ["3"]);
  assert.equal(read?.title, "Our mods");
  assert.deepEqual(read?.items[0], { id: "2", title: "Two", upload: "b", updated: new Date(1_765_000_000_000).toISOString(), image: "https://images.example.test/p.jpg", bytes: 2048 });
  assert.equal(await steamWorkshopCollections(steam({}, {}).post).read("1"), null, "an item is not a collection");
});

const identity = { id: "i-1", displayName: "Ada", roleId: "owner", directGrants: [] } as unknown as Identity;

function store(revision: unknown = null) {
  const written: PanelPreset[] = [];
  const ports: PanelPresetPorts = {
    presetIds: async () => [],
    claim: async () => true,
    write: async (preset) => { written.push(preset); },
    publish: async () => {},
    revision: async () => revision,
  };
  return { ports, written };
}

test("a Zomboid preset saved from a collection link keeps the collection's id and its snapshot", async () => {
  assert.deepEqual(findGameModule("zomboid")?.presetForm?.fields.map((field) => [field.path, field.kind, field.source]), [
    ["version", "list", undefined], ["mods.collection", "collection", "steam-workshop"],
  ]);
  const { ports, written } = store();
  const source = { read: async (id: string) => id === "900" ? collection([item("1"), item("2")]) : null };
  const feature = presetsFeature(ports, { read: async () => ({}) }, undefined, { "steam-workshop": source });
  const saved = await feature.createPreset(identity, "zomboid", JSON.stringify({
    id: "ours", displayName: "Ours", spec: { version: "42", mods: { collection: "https://steamcommunity.com/sharedfiles/filedetails/?id=900" } },
  }));
  assert.equal(saved.statusCode, 202);
  assert.deepEqual(JSON.parse(written[0]!.bytes).spec, { version: "42", mods: { collection: "900", title: "Our mods", items: [item("1"), item("2")] } });

  const unknown = await feature.createPreset(identity, "zomboid", JSON.stringify({ id: "other", displayName: "Other", spec: { version: "42", mods: { collection: "901" } } }));
  assert.equal(unknown.statusCode, 400);
  assert.match(String(unknown.body), /no such collection/);
  const forged = await feature.createPreset(identity, "zomboid", JSON.stringify({ id: "forged", displayName: "Forged", spec: { version: "42", mods: { collection: "900", items: [] } } }));
  assert.match(String(forged.body), /spec\.mods\.items: not set from the console/, "the snapshot is the API's, never the caller's");
});

test("a check compares the current revision's snapshot with the collection now", async () => {
  const revision = { spec: { version: "42", mods: { collection: "900", title: "Our mods", items: [item("1"), item("2")] } } };
  const source = { read: async () => collection([item("1", "u-new"), item("3")]) };
  const feature = presetsFeature(store(revision).ports, { read: async () => ({}) }, undefined, { "steam-workshop": source }, () => new Date("2026-12-15T10:00:00Z"));
  const checked = await feature.modChanges("zomboid", "ours");
  assert.equal(checked.statusCode, 200);
  assert.deepEqual(JSON.parse(String(checked.body)), {
    collection: { id: "900", title: "Our mods" }, checkedAt: "2026-12-15T10:00:00.000Z",
    changes: [
      { kind: "updated", before: item("1"), after: entry(item("1", "u-new")) },
      { kind: "added", item: entry(item("3")) },
      { kind: "removed", item: item("2") },
    ],
  });
  const plain = presetsFeature(store({ spec: { version: "42" } }).ports, { read: async () => ({}) }, undefined, { "steam-workshop": source });
  assert.equal((await plain.modChanges("zomboid", "vanilla")).statusCode, 404);
});
