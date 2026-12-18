import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { operationShare } from "../src/core/operation-progress.ts";
import { Players } from "../src/skins/console/WorldFacts.tsx";
import { ListItemWorld } from "../src/skins/console/ui/ListColumn.tsx";
import { rowWork, type RowWork } from "../src/skins/console/ui/RowProgress.tsx";
import { Table } from "../src/skins/console/ui/Table.tsx";
import { TrackList } from "../src/skins/console/ui/TrackList.tsx";

// A row that lives: the operation that holds it as a rule (A24), the row that came to rest (A25), a count that ticks (A8).

type Row = Readonly<{ id: string; name: string; work: RowWork | null }>;

const RULE = /<span aria-hidden="true" class="c-row-progress" style="--c-row-fill:([0-9.]+)"><\/span>/g;
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const rows: Row[] = [
  { id: "a", name: "Sandbox", work: { since: ago(5), expectedSeconds: 10 } },
  { id: "b", name: "Survival", work: null },
];

test("operationShare: in step with the expected time, never full before the operation ends", () => {
  const start = "2026-12-18T10:00:00.000Z";
  const at = (seconds: number) => operationShare(start, 10, Date.parse(start) + seconds * 1000);
  assert.equal(at(0), 0);
  assert.ok(Math.abs(at(5) - 0.45) < 1e-9);
  assert.ok(Math.abs(at(10) - 0.9) < 1e-9);
  assert.ok(at(30) > at(10) && at(30) < 0.95, "over time it still moves, and stops short of full");
  assert.ok(Math.abs(operationShare(start, undefined, Date.parse(start) + 30_000) - 0.45) < 1e-9, "a minute when no usual time is known");
});

test("rowWork: an operation is a row's work, a stop drains, and no operation is no work", () => {
  assert.equal(rowWork(null), null);
  assert.equal(rowWork(undefined), null);
  assert.deepEqual(rowWork({ type: "start", startedAt: "t", expectedSeconds: 10 }), { since: "t", expectedSeconds: 10, drains: false });
  assert.equal(rowWork({ type: "stop", startedAt: "t" })?.drains, true);
});

test("Table: a row with work draws one hidden rule in its first cell; a row at rest draws none; a rested row is marked", () => {
  const markup = renderToStaticMarkup(createElement(Table<Row>, {
    label: "Worlds",
    rows,
    rowKey: (row) => row.id,
    progress: (row) => row.work,
    rested: new Set(["b"]),
    columns: [
      { id: "n", header: "Name", kind: "lead", render: (row) => row.name },
      { id: "s", header: "State", render: () => "x" },
    ],
  }));
  const rules = [...markup.matchAll(RULE)];
  assert.equal(rules.length, 1, "one rule, for the one row an operation holds");
  const fill = Number(rules[0]![1]);
  assert.ok(fill > 0.4 && fill < 0.6, `half the expected time has gone: ${fill}`);
  assert.match(markup, /<tr><td class="c-col-lead" data-cut="" data-rail="">Sandbox<span aria-hidden="true" class="c-row-progress"/, "the rule stands in the first cell, so the row is its containing block");
  assert.match(markup, /<tr class="c-rested"><td class="c-col-lead" data-cut="" data-rail="">Survival<\/td>/);
});

test("TrackList: a row with work draws the rule after its cells", () => {
  const markup = renderToStaticMarkup(createElement(TrackList<Row>, {
    label: "Operations",
    rows,
    rowKey: (row) => row.id,
    progress: (row) => row.work,
    tracks: [{ id: "n", header: "Name", width: "1fr", render: (row) => row.name }],
  }));
  assert.equal([...markup.matchAll(RULE)].length, 1);
  assert.match(markup, /role="cell">Sandbox<\/span><span aria-hidden="true" class="c-row-progress"/);
});

test("ListItemWorld: the rule stands inside the row's link, a stop drains it, and the players count ticks", () => {
  const item = (progress: RowWork | null) => renderToStaticMarkup(createElement(ListItemWorld, { href: "#/w", current: false, name: "Sandbox", players: 3, hosting: "Fleet", status: { kind: "progress", label: "Starting" }, line: "1.2", progress }));
  const filling = item({ since: ago(2), expectedSeconds: 10 });
  assert.match(filling, /class="c-row-progress" style="--c-row-fill:0\.[12]\d*"><\/span><\/a>/);
  const draining = Number([...item({ since: ago(2), expectedSeconds: 10, drains: true }).matchAll(RULE)][0]![1]);
  assert.ok(draining > 0.7 && draining < 0.9, `a stop starts full and empties: ${draining}`);
  assert.doesNotMatch(item(null), /c-row-progress/);
  assert.match(filling, /<span class="c-tick">3<\/span>/);
});

test("Players: the count is a Tick, so it counts to a new value; unknown stays a dash", () => {
  assert.match(renderToStaticMarkup(createElement(Players, { count: 3 })), /<span class="c-players"><svg[^>]*>.*?<\/svg><span class="c-tick">3<\/span><\/span>/);
  assert.match(renderToStaticMarkup(createElement(Players, { count: null })), /<span class="c-faint">—<\/span>/);
});
