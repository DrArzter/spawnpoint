import "./support/browser.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { action } from "../src/core/actions.ts";
import { specOf } from "../src/core/data.ts";
import { modChangeRows, modSourceHref } from "../src/core/mod-collections.ts";
import type { ModChangesModel } from "../src/core/models.ts";
import { ModChangesSheet } from "../src/skins/console/Dialogs.tsx";
import { demoModChanges, DEMO_COLLECTION_SNAPSHOTS, demoWorkshopId } from "../src/demo/mod-collections.ts";

const item = (id: string, upload = "u") => ({ id, title: `Mod ${id}`, upload, updated: "2026-12-10T00:00:00.000Z" });

test("a collection's changes read as a release's: added, changed, removed, and gone from its source", () => {
  const rows = modChangeRows("steam-workshop", [
    { kind: "updated", before: item("1"), after: item("1", "v") },
    { kind: "added", item: item("2") },
    { kind: "removed", item: item("3") },
    { kind: "gone", item: item("4") },
    { kind: "reordered" },
  ]);
  assert.deepEqual(rows.map((row) => [row.id, row.status.kind, row.updated !== null]), [
    ["updated:1", "info", true], ["added:2", "ok", true], ["removed:3", "warning", false], ["gone:4", "error", false], ["reordered", "info", false],
  ]);
  assert.equal(rows[0]!.href, "https://steamcommunity.com/sharedfiles/filedetails/?id=1");
  assert.equal(rows[4]!.href, null);
  assert.equal(modSourceHref("elsewhere", "1"), null, "a source with no pages gives no link");
});

test("a collection field puts the link at its path; the API turns it into the id and the snapshot", () => {
  const collection = { kind: "collection" as const, path: "mods.collection", label: "Workshop collection", value: " https://steamcommunity.com/sharedfiles/filedetails/?id=9 ", set: () => {}, read: action("preset.collection.read", "Read", () => {}), collection: null };
  assert.deepEqual(specOf([{ kind: "select", path: "version", label: "Build", options: { status: "loading" }, value: "42", set: () => {} }, collection]), {
    version: "42", mods: { collection: "https://steamcommunity.com/sharedfiles/filedetails/?id=9" },
  });
  assert.deepEqual(specOf([{ ...collection, value: "" }]), {}, "a preset may follow no collection");
});

test("the demo's Workshop moved on since its preset's snapshot, so the check has every kind of change", () => {
  assert.equal(demoWorkshopId("https://steamcommunity.com/sharedfiles/filedetails/?id=3100000001"), "3100000001");
  assert.equal(demoWorkshopId("https://example.com/?id=1"), null);
  const changes = demoModChanges(DEMO_COLLECTION_SNAPSHOTS["zomboid/survivors"]!, new Date("2026-12-15T00:00:00Z"));
  assert.deepEqual(new Set(changes.changes.map((change) => change.kind)), new Set(["updated", "added", "removed", "gone", "reordered"]));
});

test("the console's mod check lists each change with its mark, and offers Check again", () => {
  const model: ModChangesModel = {
    presetName: "Survivors",
    changes: { status: "ready", value: { title: "Our mods", href: "https://steamcommunity.com/sharedfiles/filedetails/?id=9", checkedAt: "2026-12-15T00:00:00.000Z", rows: modChangeRows("steam-workshop", [{ kind: "gone", item: item("4") }]) } },
    recheck: action("preset.mods.recheck", "Check again", () => {}),
    close: action("sheet.close", "Close", () => {}),
  };
  const markup = renderToStaticMarkup(createElement(ModChangesSheet, { model }));
  assert.match(markup, /data-action="preset.mods.recheck"/);
  assert.match(markup, /aria-label="Mod changes"/);
  assert.match(markup, /Mod 4/);
  assert.match(markup, /href="https:\/\/steamcommunity.com\/sharedfiles\/filedetails\/\?id=9"/);
  const empty = renderToStaticMarkup(createElement(ModChangesSheet, { model: { ...model, changes: { status: "ready", value: { ...(model.changes as { value: never }).value, rows: [] } } } }));
  assert.match(empty, /No changes since this revision/);
});
