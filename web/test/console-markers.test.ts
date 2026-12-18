import "./support/browser.ts";

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { action } from "../src/core/actions.ts";
import { Card } from "../src/skins/console/ui/Card.tsx";
import { Grow, Page } from "../src/skins/console/ui/Page.tsx";
import { DetailList } from "../src/skins/console/ui/DetailList.tsx";
import { Empty } from "../src/skins/console/ui/Empty.tsx";
import { TopBar } from "../src/skins/console/ui/Frame.tsx";
import { Grid } from "../src/skins/console/ui/Grid.tsx";
import { Indicator } from "../src/skins/console/ui/Indicator.tsx";
import { Menu } from "../src/skins/console/ui/Menu.tsx";
import { PageHeader } from "../src/skins/console/ui/PageHeader.tsx";
import { Status } from "../src/skins/console/ui/Status.tsx";
import { Table } from "../src/skins/console/ui/Table.tsx";
import { Tabs } from "../src/skins/console/ui/Tabs.tsx";
import { TrackList } from "../src/skins/console/ui/TrackList.tsx";
import { aGame, aShell, noop } from "./support/fixtures.ts";

/*
 * The layout markers the UI gate reads (web/tools/ui-audit/probe.js). A
 * primitive that promises a layout says so in its markup, so every page that
 * uses it is held to the promise without a class list in the gate.
 */

const html = (element: ReactElement) => renderToStaticMarkup(element);

test("markers: the page header is one spread line and its breadcrumb is marked", () => {
  const markup = html(createElement(PageHeader, { trail: [{ label: "Minecraft", href: "#/worlds/minecraft" }], title: "Worlds", actions: createElement("button", null, "Create") }));
  assert.match(markup, /<header class="c-page-header" data-from="760" data-layout="one-line spread" data-tip-side="bottom">/);
  assert.match(markup, /<nav aria-label="Breadcrumb" class="c-crumbs" data-layout="crumbs">/);
});

test("R14: a page is one column; one Grow takes the free height, a still Grow declares nothing can grow", () => {
  assert.equal(html(createElement(Page, null, "blocks")), '<div class="c-page" data-layout="page">blocks</div>');
  assert.equal(html(createElement(Page, { label: "Example data" }, "blocks")), '<div aria-label="Example data" class="c-page" data-layout="page" role="group">blocks</div>');
  assert.equal(html(createElement(Grow, null, "rows")), '<div class="c-grow" data-layout="grow">rows</div>');
  assert.equal(html(createElement(Grow, { still: true }, "facts")), '<div class="c-grow" data-layout="grow" data-still="true">facts</div>');
  assert.doesNotMatch(html(createElement(Card, { title: "Activity", body: "flush" }, "rows")), /data-fill/, "a card has no fill of its own");
  assert.match(html(createElement(DetailList, { columns: "band", details: [{ label: "Region", value: { type: "text", text: "eu-central-1" } }] })), /<dl class="c-detail c-detail-band">/);
});

test("markers: a card is a rail and a scope; its head spreads only with actions", () => {
  const plain = html(createElement(Card, { title: "Host" }, "body"));
  assert.match(plain, /<section class="c-card c-card-panel" data-layout="rail" data-scope="">/);
  assert.match(plain, /<h2 data-rail="">/);
  assert.doesNotMatch(plain, /c-card-head" data-layout/);
  const acting = html(createElement(Card, { title: "Host", actions: createElement("button", null, "Edit") }, "body"));
  assert.match(acting, /<header class="c-card-head" data-layout="spread">/);
  assert.match(acting, /<\/h2><div class="c-card-actions">/, "the actions follow the title, so on a phone they take the row under it");
});

test("markers: a table is a list of rows with one action column and a rail start", () => {
  const markup = html(createElement(Table<{ id: string }>, {
    label: "Worlds",
    rows: [{ id: "a" }, { id: "b" }],
    rowKey: (row) => row.id,
    columns: [
      { id: "name", header: "Name", kind: "lead", render: (row) => row.id },
      { id: "state", header: "State", render: () => "On" },
      { id: "act", header: "Actions", kind: "act", render: () => createElement("button", null, "x") },
    ],
  }));
  assert.match(markup, /<table aria-label="Worlds" class="c-table" data-layout="rows">/);
  assert.equal(markup.match(/data-col="actions"/g)?.length, 3, "the header and both rows mark their one action cell");
  assert.equal(markup.match(/data-rail=""/g)?.length, 3, "the first cell of the header and of each row starts the rail");
});

test("markers: a track list is rows, one line from 1024px", () => {
  const markup = html(createElement(TrackList<{ id: string }>, {
    label: "Releases",
    rows: [{ id: "a" }],
    rowKey: (row) => row.id,
    tracks: [{ id: "name", header: "Name", width: "1fr", render: (row) => row.id }, { id: "n", header: "N", width: "80px", kind: "num", render: () => "1" }],
  }));
  assert.match(markup, /data-layout="rows" role="table"/);
  assert.match(markup, /data-from="1024" data-layout="one-line" role="row"/);
});

test("markers: details are pairs, an empty state is centred, a grid is a grid", () => {
  assert.match(html(createElement(DetailList, { details: [{ label: "Address", value: { type: "text", text: "a" } }] })), /class="c-detail-item" data-layout="pair"/);
  assert.match(html(createElement(Empty, { icon: "info", title: "No worlds" })), /class="c-empty" data-layout="centred"/);
  assert.match(html(createElement(Grid, { kind: "home" }, "x")), /class="c-grid c-grid-home" data-layout="grid"/);
});

test("markers: a status and a status indicator name their state; a plain fact does not", () => {
  assert.match(html(createElement(Status, { status: { kind: "ok", label: "Online" } })), /data-status="ok"/);
  assert.match(html(createElement(Indicator, { status: { kind: "warning", label: "Behind" } })), /data-status="warning"/);
  assert.doesNotMatch(html(createElement(Indicator, { icon: "dns", label: "Persistent" })), /data-status/);
});

test("markers: menus are their own layer; the tab ink is a glyph laid over its tab", () => {
  const anchor = { current: null };
  assert.match(html(createElement(Menu, { id: "m", label: "More", groups: [{ actions: [action("a", "A", noop)] }], open: false, anchor, onClose: noop })), /class="c-menu c-popover" data-layer="menu"/);
  const tabs = html(createElement(Tabs<"a" | "b">, { label: "World", prefix: "w", tabs: [{ id: "a", label: "A" }, { id: "b", label: "B" }], value: "a", onChange: noop }));
  assert.match(tabs, /class="c-tab-ink" data-layer="glyph"/);
});

// Owner rules that the markup alone decides.

test("rule 1: header slots carry no explanatory paragraph", () => {
  const header = html(createElement(PageHeader, { trail: [{ label: "Minecraft", href: "#/worlds/minecraft" }], title: "Worlds", count: 2, after: createElement("span", null, "x"), actions: createElement("button", null, "y") }));
  const card = html(createElement(Card, { title: "Host", meta: "· 3 players", actions: createElement("button", null, "Edit") }, "body"));
  assert.doesNotMatch(header, /<p[\s>]/);
  assert.doesNotMatch(card.slice(0, card.indexOf("c-card-body")), /<p[\s>]/);
});

test("rule 6: the breadcrumb's last item is the one h1, and no crumb repeats it", () => {
  const markup = html(createElement(PageHeader, { trail: [{ label: "Minecraft", href: "#/worlds/minecraft" }, { label: "Worlds", href: "#/worlds/minecraft" }], title: "Survival" }));
  assert.equal(markup.match(/<h1/g)?.length, 1);
  assert.match(markup, /<nav[^>]*data-layout="crumbs">.*<h1[^>]*>Survival<\/h1><\/nav>/);
  assert.doesNotMatch(markup.slice(0, markup.indexOf("<h1")), />Survival</);
});

test("rule 7: the top bar holds no theme control", () => {
  const model = aShell(aGame(), {
    navigation: [],
    page: "worlds",
    viewer: { displayName: "Demo owner", inTelegram: false },
    demo: true,
    observedAt: "Sep 23, 2026, 2:01 PM",
    openProfile: action("shell.profile", "Open my profile", noop),
    refreshedAtIso: "2026-09-23T14:01:00Z",
    refreshAction: () => action("refresh", "Refresh", noop),
    appearance: { preference: "system", theme: "light", accent: "#1a73e8", label: "System theme (light)", setPreference: async () => undefined, setAccent: async () => undefined, palette: "iris", setPalette: async () => undefined },
  });
  const markup = html(createElement(TopBar, { model, scope: null, onSearch: noop }));
  assert.match(markup, /class="c-topbar"/);
  assert.doesNotMatch(markup, /theme|dark mode|light mode|appearance|contrast/i);
});

test("markers: every Grid kind is a ruled panel that emits its grid marker, and a card in it is a cell (ADR-0115)", () => {
  for (const kind of ["detail", "stat", "name", "band", "metrics", "profile", "stack"] as const) {
    const grid = html(createElement(Grid, { kind }, createElement(Card, { title: "Session" }, "x")));
    assert.match(grid, new RegExp(`<div class="c-grid c-grid-${kind}" data-layout="grid"><section class="c-card c-card-cell"`), kind);
    assert.doesNotMatch(grid, /c-card-panel/, `${kind}: no framed card inside the ruled panel`);
  }
  const nested = html(createElement(Grid, { kind: "stack" }, createElement(Card, { title: "Outer" }, createElement(Card, { title: "Inner" }, "x"))));
  assert.match(nested, /c-card c-card-cell.*c-card c-card-panel/, "a card inside a cell's body is a panel again");
});

test("markers: only Card writes the c-card class, so every card takes its cell or panel look from its grid (ADR-0115)", () => {
  const root = new URL("../src/skins/console/", import.meta.url).pathname;
  const offenders = sourceFiles(root).filter((file) => !file.endsWith("/ui/Card.tsx") && /["'` ]c-card["'` ]/.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("markers: every card head has the one head height, set from the small control, so a head with a link is not taller (owner note)", () => {
  const css = (name: string) => readFileSync(new URL(`../src/skins/console/styles/${name}`, import.meta.url), "utf8");
  assert.match(css("tokens.css"), /--c-card-head: calc\(var\(--c-ctl-sm\) \+ 9px\);/);
  assert.match(css("card.css"), /\.c-card-head \{[^}]*min-height: var\(--c-card-head\);/);
});

test("markers: a refused button is unmistakable: no fill, a dashed line, faint ink, and never a lowered opacity (owner rule)", () => {
  const sheet = readFileSync(new URL("../src/skins/console/styles/button.css", import.meta.url), "utf8");
  const rule = sheet.match(/\.c-btn\[aria-disabled="true"\] \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /border: 1px dashed var\(--c-line-2\);/);
  assert.match(rule, /background: none;/);
  assert.match(rule, /color: var\(--c-ink-3\);/);
  const sheets = ["button.css", "fields.css", "tiles.css"].map((name) => readFileSync(new URL(`../src/skins/console/styles/${name}`, import.meta.url), "utf8")).join("\n");
  assert.doesNotMatch(sheets, /aria-disabled="true"\][^{]*\{[^}]*opacity: \.\d/, "no disabled control is dimmed by opacity");
});

test("markers: a head that leads to its list has one link, and that link is its title (owner rule)", () => {
  const head = html(createElement(Card, { title: "Online now", titleHref: "#/worlds/minecraft", count: 1 }, "rows"));
  assert.equal(head.match(/<a /g)?.length, 1);
  assert.match(head, /<h2 data-rail=""><a class="c-card-title-link" href="#\/worlds\/minecraft">Online now<svg[^>]*width="16"/);
  assert.doesNotMatch(head, /c-card-actions/);
});
