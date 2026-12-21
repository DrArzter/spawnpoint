import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { action } from "../src/core/actions.ts";
import { sourceView } from "../src/core/preset-source.ts";
import { flashItems, pageKey, startsAtTop, transitionKind } from "../src/skins/console/Shell.tsx";
import { ActionButton, LinkButton, withoutRepeatedReason } from "../src/skins/console/ui/ActionButton.tsx";
import { lower, raise, topOf } from "../src/skins/console/ui/Layer.tsx";
import { ProgressBar } from "../src/skins/console/ui/ProgressBar.tsx";
import { Boot } from "../src/skins/console/Boot.tsx";
import { Address } from "../src/skins/console/ui/Address.tsx";
import { relativeTime } from "../src/skins/console/ui/Ago.tsx";
import { Card } from "../src/skins/console/ui/Card.tsx";
import { Copy } from "../src/skins/console/ui/Copy.tsx";
import { AvatarSkeleton } from "../src/skins/console/ui/Avatar.tsx";
import { GameGlyph } from "../src/skins/console/ui/GameGlyph.tsx";
import { DetailList } from "../src/skins/console/ui/DetailList.tsx";
import { Decision } from "../src/skins/console/ui/Decision.tsx";
import { Dialog, dimPress, escapeOutcome, FIRST_FOCUS, firstFocus, onDim, restoreFocus } from "../src/skins/console/ui/Dialog.tsx";
import { invitationDirty } from "../src/core/data.ts";
import { Empty, LoadError } from "../src/skins/console/ui/Empty.tsx";
import { Checkbox, Field, FieldAction, Select, TextArea, TextInput, Toggle } from "../src/skins/console/ui/Fields.tsx";
import { applyFilter, FilterBar } from "../src/skins/console/ui/FilterBar.tsx";
import { elapsed } from "../src/skins/console/ui/Flashbar.tsx";
import { frameItems } from "../src/skins/console/ui/Frame.tsx";
import { Grid } from "../src/skins/console/ui/Grid.tsx";
import { Indicator } from "../src/skins/console/ui/Indicator.tsx";
import { MarkedText } from "../src/skins/console/ui/MarkedText.tsx";
import { menuStep, menuTip, openFocus } from "../src/skins/console/ui/Menu.tsx";
import { Choice as TileChoice, tileStep } from "../src/skins/console/ui/Choice.tsx";
import { Grow as WholeGrow } from "../src/skins/console/ui/Page.tsx";
import { Setting as WideSetting, Settings as FillSettings } from "../src/skins/console/ui/Setting.tsx";
import { MenuButton } from "../src/skins/console/ui/MenuButton.tsx";
import { nextLeaving, stackOf } from "../src/skins/console/ui/leaving.ts";
import { restoredTracks } from "../src/skins/console/ui/rows.ts";
import { SourceRef } from "../src/skins/console/ui/SourceRef.tsx";
import { ListColumn, ListItemIcon, ListItemPerson, ListItemWorld, ListItemWorldSkeleton } from "../src/skins/console/ui/ListColumn.tsx";
import { Notice } from "../src/skins/console/ui/Notice.tsx";
import { PageHeader, rowIsTight } from "../src/skins/console/ui/PageHeader.tsx";
import { pageOf, Pager } from "../src/skins/console/ui/Pager.tsx";
import { Person } from "../src/skins/console/ui/Person.tsx";
import { TablePreferences } from "../src/skins/console/ui/Preferences.tsx";
import { HostLog } from "../src/skins/console/ui/HostLog.tsx";
import { scrollToShow, Segmented } from "../src/skins/console/ui/Segmented.tsx";
import { SidePanel } from "../src/skins/console/ui/SidePanel.tsx";
import { clampPanelWidth, PANEL_MIN_WIDTH, PANEL_PAGE_STRIP } from "../src/skins/console/ui/panel-width.ts";
import { Skeleton, SkeletonGroup } from "../src/skins/console/ui/Skeleton.tsx";
import { SplitPage } from "../src/skins/console/ui/SplitPage.tsx";
import { StatCard, StatSkeleton } from "../src/skins/console/ui/StatCard.tsx";
import { markShape, Status } from "../src/skins/console/ui/Status.tsx";
import type { StatusKind } from "../src/core/status.ts";
import { nextSort, Table } from "../src/skins/console/ui/Table.tsx";
import { TabPanel, Tabs } from "../src/skins/console/ui/Tabs.tsx";
import { Tick } from "../src/skins/console/ui/Tick.tsx";
import { Tile, Tiles } from "../src/skins/console/ui/Tile.tsx";
import { ChartSkeleton } from "../src/skins/console/ui/TimeSeriesChart.tsx";
import { growCap, previewCount, previewSlots, previewStretch, TrackList, TrackTitle } from "../src/skins/console/ui/TrackList.tsx";
import { Choice, choiceKind, choiceMatches } from "../src/skins/console/ui/Choice.tsx";
import { aGame, aShell, noop } from "./support/fixtures.ts";

// The console primitives' contracts: semantic markup, accessible names, stable
// classes and every Action reachable with its data-action (AGENTS.md).

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

test("ActionButton: a refused action stays focusable, says why, and keeps its id", () => {
  const refused = html(createElement(ActionButton, { action: action("session.start", "Start", noop, { disabled: true, hint: "Your role cannot start sessions.", icon: "play_arrow" }), variant: "primary" }));
  assert.match(refused, /data-action="session.start"/);
  assert.match(refused, /aria-disabled="true"/);
  assert.doesNotMatch(refused, /\sdisabled=""/, "never the disabled attribute: it would drop focus and the tooltip");
  assert.match(refused, /data-tip="Your role cannot start sessions."/);
  assert.match(refused, /, unavailable: Your role cannot start sessions./);
  assert.match(refused, /class="c-btn c-btn-primary"/);
  const iconOnly = html(createElement(ActionButton, { action: action("refresh", "Refresh", noop, { icon: "refresh" }), iconOnly: true, size: "sm" }));
  assert.match(iconOnly, /aria-label="Refresh"/);
  assert.match(iconOnly, /c-btn-sm c-btn-icon/);
  assert.match(html(createElement(ActionButton, { action: action("x", "Save", noop, { busy: true }) })), /aria-busy="true"/);
  assert.match(html(createElement(LinkButton, { href: "#/worlds", label: "All worlds" })), /<a class="c-btn c-btn-default" href="#\/worlds">/);
});

test("ActionButton and LinkButton: a worded button draws no icon unless it is busy (ADR-0115)", () => {
  assert.doesNotMatch(html(createElement(ActionButton, { action: action("session.stop", "Stop", noop, { icon: "stop" }) })), /<svg/);
  assert.match(html(createElement(ActionButton, { action: action("session.stop", "Stop", noop, { icon: "stop", busy: true }) })), /<svg[^>]*class="[^"]*c-spin/);
  assert.match(html(createElement(ActionButton, { action: action("refresh", "Refresh", noop, { icon: "refresh" }), iconOnly: true })), /<svg/);
  assert.doesNotMatch(html(createElement(LinkButton, { href: "#/worlds", label: "All worlds", icon: "public" })), /<svg/);
  assert.match(html(createElement(LinkButton, { href: "#/worlds", label: "All worlds", icon: "public", iconOnly: true })), /<svg/);
});

test("FieldAction: one row for a field and the button that acts on it, a form when it submits (owner rule)", () => {
  const form = html(createElement(FieldAction, { onSubmit: noop }, createElement(TextInput, { "aria-label": "Email" }), createElement(ActionButton, { action: action("invite", "Create invitation", noop) })));
  assert.match(form, /^<form class="c-field-action" data-layout="field-action"><input[^>]*class="c-input"[^>]*><button[^>]*class="c-btn c-btn-default"/);
  assert.match(html(createElement(FieldAction, { size: "sm" }, "x")), /^<div class="c-field-action c-field-action-sm" data-layout="field-action">/);
  const sheet = readFileSync(new URL("../src/skins/console/styles/fields.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-field-action > \.c-btn \{\s*height: var\(--c-field\);/, "the button takes the input's height");
});

test("withoutRepeatedReason: a refused action beside a status that says why keeps no tooltip of its own", () => {
  const start = action("session.start", "Start", noop, { disabled: true, hint: "Holder is using the shared host." });
  assert.equal(withoutRepeatedReason(start, { kind: "held", label: "Host in use", reason: "Holder is using the shared host." }).hint, undefined);
  assert.equal(withoutRepeatedReason(start, { kind: "ready", label: "Ready" }).hint, "Holder is using the shared host.");
});

test("PageHeader: the actions row is tight only when its whole labels cannot fit, counting a cut label at its whole width", () => {
  const items = [{ width: 98, cut: 0 }, { width: 161, cut: 0 }, { width: 44, cut: 0 }];
  assert.equal(rowIsTight({ width: 328, gap: 8, items }), false, "English at 360: 319px of labels in a 328px row");
  assert.equal(rowIsTight({ width: 328, gap: 8, items: [{ width: 153, cut: 0 }, { width: 115, cut: 115 }, { width: 44, cut: 0 }] }), true, "Russian at 360 stays tight while its label is cut");
  assert.equal(rowIsTight({ width: 500, gap: 8, items: [{ width: 153, cut: 0 }, { width: 115, cut: 115 }, { width: 44, cut: 0 }] }), false, "a wider row frees it again");
});

test("MenuButton: a labelled menu is wrapped as c-menu-btn, so a header row shares it like a button", () => {
  const markup = html(createElement(MenuButton, { id: "worlds.bulk", label: "Actions", groups: [{ actions: [action("a", "Start", noop)] }] }));
  assert.match(markup, /^<span class="c-overflow c-menu-btn"><button[^>]*class="c-btn/);
});

test("PageHeader: the breadcrumb is the title, with a back button for the phone", () => {
  const game = { code: "MC", displayName: "Minecraft", presentation: { tint: "teal", scene: null } };
  const markup = html(createElement(PageHeader, { trail: [{ label: "Minecraft", href: "#/home/minecraft", game }, { label: "Worlds", href: "#/worlds/minecraft" }], title: "Survival", count: 3, actions: "acts" }));
  // The game's segment is the game's mark and its name on one line, the link the whole of it (GameName).
  assert.match(markup, /<span class="c-crumb c-crumb-game"><a class="c-game-name" href="#\/home\/minecraft"><span aria-hidden="true" class="c-glyph c-glyph-sm c-glyph-tint-teal">.*?<span class="c-game-name-text">Minecraft<\/span><\/a>/);
  assert.match(markup, /<span class="c-crumb"><a href="#\/worlds\/minecraft">Worlds<\/a>/, "a segment that is no game stays a plain link");
  assert.match(markup, /<nav aria-label="Breadcrumb"/);
  assert.match(markup, /<h1 aria-current="page" tabindex="-1" data-cut="Survival">Survival<span class="c-count">3<\/span><\/h1>/);
  assert.match(markup, /aria-label="Back to Worlds"/);
  assert.match(markup, /c-crumb c-crumb-game/);
  assert.equal((markup.match(/<h1/g) ?? []).length, 1);
  assert.match(markup, /class="c-page-actions"/);
});

test("Card: a live card names its one moving sign; an idle card carries none (A22, A23)", () => {
  const card = (live?: "beat") => html(createElement(Card, { title: "Session", live }, "facts"));
  assert.match(card("beat"), /<section class="c-card c-card-panel" data-layout="rail" data-live="beat" data-scope="">/);
  assert.doesNotMatch(card(), /data-live/);
});

test("Card and Grid: the title at the start, actions at the end, a grid that stretches", () => {
  const card = html(createElement(Card, { title: "Session", count: 2, actions: "a", body: "flush" }, "body"));
  assert.match(card, /<section class="c-card c-card-panel" data-layout="rail" data-scope=""><header class="c-card-head" data-layout="spread"><h2 data-rail="">Session<span class="c-count"><span class="c-tick">2<\/span><\/span><\/h2><div class="c-card-actions">a<\/div>/);
  assert.match(card, /c-card-body c-card-body-flush/);
  assert.match(html(createElement(Card, { label: "Hero" }, "x")), /<section aria-label="Hero" class="c-card c-card-panel" data-layout="rail" data-scope="">/);
  assert.match(html(createElement(Grid, { kind: "stat" }, "x")), /class="c-grid c-grid-stat"/);
});

test("Status: a drawn mark and a word in the state's tone, never colour alone", () => {
  assert.match(html(createElement(Status, { status: { kind: "ok", label: "Online" } })), /c-status c-tone-ok.*c-mark c-mark-fill.*Online/);
  assert.match(html(createElement(Status, { status: { kind: "progress", label: "Starting" } })), /c-status c-tone-busy.*c-mark-spin.*Starting/);
  assert.match(html(createElement(Status, { status: { kind: "archived", label: "Archived" } })), /c-tone-off/);
  const ready = html(createElement(Status, { status: { kind: "ready", label: "Ready" } }));
  assert.match(ready, /c-tone-off[^"]*" data-status="ready"/, "a world that can start is not drawn as Online");
  assert.match(ready, /c-mark-hollow/, "its mark is the hollow square");
  assert.match(html(createElement(Status, { status: { kind: "unknown", label: "Unknown" } })), /c-tone-warn/);
});

test("Status and Indicator: every kind draws its own CSS shape and no svg (ADR-0115)", () => {
  const kinds: StatusKind[] = ["ok", "ready", "held", "progress", "pending", "off", "archived", "absent", "unknown", "warning", "error", "info"];
  const shapes = new Set<string>();
  for (const kind of kinds) {
    const status = html(createElement(Status, { status: { kind, label: kind } }));
    const shape = status.match(/c-mark c-mark-([a-z]+)/)?.[1];
    assert.ok(shape, `${kind} draws a mark`);
    assert.equal(shape, markShape(kind));
    shapes.add(shape);
    assert.doesNotMatch(status, /<svg/, `${kind} draws no icon`);
    const indicator = html(createElement(Indicator, { status: { kind, label: kind } }));
    assert.match(indicator, new RegExp(`c-mark-${shape}`));
    assert.doesNotMatch(indicator, /<svg/);
  }
  assert.equal(shapes.size, kinds.length, "no two kinds share a shape");
});

test("every status kind has its own segment rule in the worlds-by-state bar, off included", () => {
  const sheet = readFileSync(new URL("../src/skins/console/styles/worlds.css", import.meta.url), "utf8");
  for (const kind of ["ok", "ready", "held", "progress", "pending", "off", "archived", "absent", "unknown", "warning", "error", "info"]) {
    assert.match(sheet, new RegExp(`\\.c-bystate-${kind}\\b`), kind);
  }
});

test("Notice, Empty and LoadError: one line, one title, at most one Action", () => {
  const notice = html(createElement(Notice, { notice: { id: "load", tone: "error", title: "Current state could not be loaded", action: action("refresh.notice", "Try again", noop) } }));
  assert.match(notice, /role="alert"/);
  assert.match(notice, /data-action="refresh.notice"/);
  const empty = html(createElement(Empty, { icon: "public", title: "No worlds" }));
  assert.match(empty, /<div class="c-empty" data-layout="centred">/);
  assert.doesNotMatch(empty, /<p[\s>]/, "an empty state carries no description");
  const failed = html(createElement(LoadError, { title: "Backups could not be loaded", verb: "read backups", error: "boom", kind: "failed", retry: action("backups.retry", "Try again", noop) }));
  assert.match(failed, /role="alert"/);
  assert.match(failed, /data-action="backups.retry"/);
  assert.match(failed, /boom/);
  const forbidden = html(createElement(LoadError, { title: "x", verb: "read backups", error: "no", kind: "forbidden", retry: action("backups.retry", "Try again", noop) }));
  assert.match(forbidden, /Your role cannot read backups/);
  assert.doesNotMatch(forbidden, /data-action/, "a role refusal offers nothing to press");
  const unavailable = html(createElement(LoadError, { title: "x", verb: "read backups", error: "No answer.", kind: "unavailable", retry: action("backups.retry", "Try again", noop) }));
  assert.match(unavailable, />Unavailable</);
  assert.match(unavailable, /data-action="backups.retry"/, "an API that did not answer keeps Retry");
});

test("Skeleton: a text placeholder is one line of its container, a block gives its size", () => {
  assert.match(html(createElement(Skeleton, { text: true, width: "40%" })), /aria-hidden="true" class="c-skeleton c-skeleton-text" style="width:40%"/);
  assert.match(html(createElement(Skeleton, { height: "var(--c-ctl-sm)", width: 72 })), /style="width:72px;height:var\(--c-ctl-sm\)"/);
});

test("Loading lists keep the geometry of loaded ones: same cells, classes, labels and tracks", () => {
  const columns = [
    { id: "n", header: "Name", kind: "lead" as const, render: (row: Row) => row.name },
    { id: "p", header: "Players", kind: "num" as const, render: (row: Row) => String(row.players) },
    { id: "w", header: "Wipe", kind: "wide" as const, render: () => "1" },
    { id: "a", header: "Actions", kind: "act" as const, render: () => "x" },
  ];
  const table = html(createElement(Table<Row>, { label: "Loading table", rows: [], loading: true, rowKey: (row) => row.id, columns }));
  assert.equal((table.split("<tbody")[1]!.match(/<tr>/g) ?? []).length, 3, "three placeholder rows while the count is unknown");
  assert.match(table, /<td class="c-col-lead" data-rail=""><span aria-hidden="true" class="c-skeleton c-skeleton-text"/);
  assert.match(table, /<td class="c-col-wide" data-label="Wipe">/, "a cell keeps its label and its responsive class");
  assert.match(table, /<td class="c-col-act" data-col="actions">/);
  const list = html(createElement(TrackList<Row>, {
    label: "Loading list",
    rows: [],
    loading: true,
    rowKey: (row) => row.id,
    tracks: [
      { id: "what", header: "Operation", width: "minmax(0, 1fr)", kind: "stack", render: () => null },
      { id: "for", header: "For", width: "120px", kind: "optional", render: () => null },
      { id: "act", header: "Action", width: "auto", kind: "end", quietHeader: true, render: () => null },
    ],
  }));
  assert.match(list, /aria-busy="true" aria-label="Loading list"/);
  assert.equal((list.match(/class="c-tracklist-row"/g) ?? []).length, 3);
  assert.match(list, /c-track c-track-optional/, "an optional track keeps hiding where the loaded one does");
  assert.doesNotMatch(list, /<a /, "a placeholder row links nowhere");
  assert.match(html(createElement(StatSkeleton)), /<section class="c-card c-card-(cell|panel) c-stat"/);
  assert.match(html(createElement(ChartSkeleton)), /c-chart-plot[\s\S]*c-chart-area[\s\S]*c-chart-foot/);
  assert.match(html(createElement(Card, { loading: true }, "x")), /<header class="c-card-head"><h2[^>]*><span aria-hidden="true" class="c-skeleton c-skeleton-text"/);
  assert.match(html(createElement(ListItemWorldSkeleton, { standalone: true })), /<div class="c-listitem-slot c-listitem-standalone"><div class="c-listitem c-listitem-world">/);
  const slots = (markup: string) => [...markup.matchAll(/<span class="(c-listitem-[a-z]+)"/g)].map((match) => match[1]);
  const loaded = html(createElement(ListItemWorld, { href: "#/w", current: false, name: "Survival", players: 3, hosting: "Fleet", status: { kind: "ok", label: "Online" }, line: "1.2", address: "a.example:25565" }));
  assert.deepEqual(slots(html(createElement(ListItemWorldSkeleton))), slots(loaded), "the placeholder row has the loaded row's slots, in order");
});

test("Skeleton: one announced region, placeholders hidden from assistive technology", () => {
  const markup = html(createElement(SkeletonGroup, null, createElement(Skeleton, { height: 52 })));
  assert.match(markup, /<output aria-busy="true" aria-label="Loading" class="c-skeleton-group">/);
  assert.match(markup, /aria-hidden="true" class="c-skeleton" style="width:100%;height:52px"/);
  // A flow group lays its placeholders in the parent's layout; a fill block takes the free height, so it sets none.
  const flow = html(createElement(SkeletonGroup, { flow: true }, createElement(Skeleton, { fill: true })));
  assert.match(flow, /<output aria-busy="true" aria-label="Loading" class="c-skeleton-group c-skeleton-flow">/);
  assert.match(flow, /class="c-skeleton c-skeleton-fill" style="width:100%"/);
});

test("Dialog and SidePanel: labelled modal surfaces whose Cancel runs the model's Action", () => {
  const dialog = html(createElement(Dialog, { title: "Delete Survival?", cancel: action("cancel", "Cancel", noop), actions: createElement(ActionButton, { action: action("confirm", "Delete", noop, { danger: true }), variant: "danger" }) }, "body"));
  assert.match(dialog, /<dialog aria-labelledby="[^"]+" class="c-dialog">/);
  assert.match(dialog, /data-action="cancel"/);
  assert.match(dialog, /data-action="confirm"/);
  assert.ok(dialog.indexOf('data-action="cancel"') < dialog.indexOf('data-action="confirm"'), "Cancel comes before the primary");
  assert.match(dialog, /aria-label="Close"/);
  assert.match(html(createElement(SidePanel, { title: "Game settings", cancel: action("sheet.close", "Cancel", noop) })), /class="c-panel"/);
  assert.match(html(createElement(SidePanel, { title: "config/a.toml", cancel: action("sheet.close", "Cancel", noop), wide: true })), /class="c-panel c-panel-wide"/);
});

test("SidePanel: every drawer carries a labelled, focusable separator; one without a footer closes from its head", () => {
  const drawer = html(createElement(SidePanel, { title: "Assistant", cancel: action("assistant.close", "Close", noop), wide: true }, "body"));
  assert.match(drawer, /class="c-panel-grip"/);
  assert.match(drawer, /role="separator"/);
  assert.match(drawer, /aria-orientation="vertical"/);
  assert.match(drawer, /aria-label="Panel width"/);
  assert.match(drawer, /tabindex="0"/i);
  assert.doesNotMatch(drawer, /c-panel-foot/);
  assert.match(drawer, /data-action="assistant\.close"/, "the head's close button is the Action's control");
  const form = html(createElement(SidePanel, { title: "Game settings", cancel: action("sheet.close", "Cancel", noop), actions: createElement(ActionButton, { action: action("game-settings.save", "Save", noop), variant: "primary" }) }));
  assert.match(form, /class="c-panel-grip"/, "a form drawer is resized the same way");
  assert.match(form, /c-panel-foot/);
  assert.doesNotMatch(html(createElement(Dialog, { title: "Delete?", cancel: action("cancel", "Cancel", noop) })), /c-panel-grip/, "a centred dialog is not a drawer");
});

test("the dim area closes every dialog and side panel, a confirmation included; only a press that goes down and comes up on it counts, and typed input asks first (owner rule)", () => {
  const box = { left: 800, top: 0, right: 1440, bottom: 900 };
  assert.equal(onDim({ x: 400, y: 300 }, box), true);
  assert.equal(onDim({ x: 900, y: 300 }, box), false);
  assert.equal(dimPress(true, true, false), "close");
  assert.equal(dimPress(false, true, false), "none", "a drag or selection that starts inside and ends on the dim");
  assert.equal(dimPress(true, false, false), "none", "a press that ends inside");
  assert.equal(dimPress(true, true, true), "ask", "unsaved input is not lost without a question");
  const source = readFileSync(new URL("../src/skins/console/ui/Dialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /data-dim|dimCloses/, "no surface opts out of the dim");
});

test("a dirty surface asks on Escape as on the dim; a clean one closes (owner rule)", () => {
  assert.equal(escapeOutcome(true), "ask");
  assert.equal(escapeOutcome(false), "close");
});

test("dirty comes from the model's draft, so a change made only with buttons counts (review item 2)", () => {
  assert.equal(invitationDirty("broadcast", "", 0), false, "nothing changed");
  assert.equal(invitationDirty("direct", "", 0), true, "a Segmented pick alone fires no input event and still counts");
  assert.equal(invitationDirty("broadcast", "", 2), true, "a recipient picked by a checkbox");
  assert.equal(dimPress(true, true, invitationDirty("direct", "", 0)), "ask");
  const panel = (dirty: boolean) => html(createElement(SidePanel, { title: "Invite players", cancel: action("invite.close", "Cancel", noop), dirty, actions: createElement(ActionButton, { action: action("invite.send", "Send", noop) }) }));
  assert.doesNotMatch(panel(true), /c-dialog-ask/, "the question shows only after a press or Escape");
});

test("a preview TrackList is always limited: whole rows only, and a more-row that names every row it leaves out (owner rule)", () => {
  assert.equal(previewSlots(null, 0, 60, 3, 6), 6, "an unlimited box, a phone included, holds the cap");
  assert.equal(previewSlots(600, 0, 60, 3, 6), 6, "a tall cell holds no more than the cap");
  assert.equal(previewSlots(250, 34, 60, 3, 6), 3, "a cell holds the whole rows that fit");
  assert.equal(previewSlots(100, 0, 60, 2, 6), 2, "a short cell still holds two slots: one whole row and the more-row");
  assert.deepEqual(previewCount(6, 20), { shown: 5, more: 15 }, "five rows and the more-row");
  assert.deepEqual(previewCount(6, 6), { shown: 6, more: 0 }, "exactly full: every row, no more-row");
  assert.deepEqual(previewCount(3, 2), { shown: 2, more: 0 });
  for (const total of [0, 1, 3, 4, 6, 7, 20, 200]) {
    for (const box of [null, 0, 100, 180, 181, 600, 2000]) {
      const slots = previewSlots(box, 34, 52, 2, 6);
      const { shown, more } = previewCount(slots, total);
      assert.equal(shown + more, total, `every one of ${total} rows is shown or named (box ${box})`);
      assert.ok(shown + (more > 0 ? 1 : 0) <= 6, "never over the cap");
      assert.ok(more === 0 || more >= 2, "a more-row never stands for one row that would fit in its place");
      if (total >= 1) assert.ok(shown >= 1, `a preview with entries shows at least one of them (${total} rows, box ${box})`);
    }
  }
  assert.equal(previewStretch(214, 0, 60, 3, true), 34 / 3, "a cut preview shares its leftover among its slots");
  assert.equal(previewStretch(600, 0, 60, 6, false), 0, "a list that runs out of rows ends with its data");
  // At the cap a slot grows only by a leftover smaller than one slot (review item 2: 975px box, 162px rows before).
  assert.equal(previewStretch(975, 40, 75, 6, true), 0, "a capped preview keeps its rows; its Grow ends at its content");
  assert.equal(previewStretch(500, 40, 75, 6, true), 10 / 6, "a leftover under one slot is still shared");
  // A Grow of one band of previews stops at its tallest cell's content; anything else in it keeps the plain Grow.
  assert.equal(growCap([270, 407], true), 407);
  assert.equal(growCap([270, 407], false), null, "a band that holds anything else keeps the plain Grow");
  assert.equal(growCap([], true), null);
  type Row = Readonly<{ id: string }>;
  const rows: Row[] = Array.from({ length: 8 }, (_, index) => ({ id: `n${index}` }));
  const markup = html(createElement(TrackList<Row>, { label: "Notifications", rows, rowKey: (row) => row.id, preview: { href: "#/inbox" }, header: false, tracks: [{ id: "t", header: "Title", width: "1fr", render: (row) => row.id }] }));
  assert.match(markup, /<div class="c-tracklist-box" data-preview="" data-cap="6" data-total="8">/, "the box says its cap and total, for the gate");
  assert.equal(markup.match(/class="c-tracklist-row"/g)?.length, 5, "five whole rows");
  assert.match(markup, /<div class="c-tracklist-row c-tracklist-more"[^>]*data-more="3" role="row"><span class="c-track c-track-span" data-rail="" role="cell"><span class="c-track-stack-body"><a class="c-track-title" href="#\/inbox">3 more<\/a>/, "the sixth slot names the other three and opens the full list");
  const short = html(createElement(TrackList<Row>, { label: "Notifications", rows: rows.slice(0, 4), rowKey: (row) => row.id, preview: { href: "#/inbox" }, header: false, tracks: [{ id: "t", header: "Title", width: "1fr", render: (row) => row.id }] }));
  assert.doesNotMatch(short, /c-tracklist-more/, "a list that fits has no more-row");
  const tracksOf = (text: string) => text.match(/style="(--c-tracks:[^"]*)"/)?.[1];
  assert.equal(tracksOf(markup), tracksOf(short), "the more-row leaves the list's tracks as they are");
  assert.equal(markup.match(/c-tracklist-more[^]*?<\/div>/)?.[0].match(/role="cell"/g)?.length, 1, "the more-row is one cell across the row, never a cell in a track");
});

test("Choice: the set's size picks the control, a segmented row, a list or a list with a filter (owner note)", () => {
  const set = (count: number, word = "Light") => Array.from({ length: count }, (_, index) => ({ label: `${word}${index}` }));
  assert.equal(choiceKind(set(3), false), "segmented", "up to 4 short options");
  assert.equal(choiceKind(set(4), false), "segmented");
  assert.equal(choiceKind(set(5), false), "list", "more than 4");
  assert.equal(choiceKind(set(2), true), "list", "a set that can grow, as languages");
  assert.equal(choiceKind(set(3, "A very long option name"), false), "list", "a long word does not fit a segment");
  assert.equal(choiceKind(set(8), false), "filter", "from 8 options a filter field");
  assert.deepEqual(choiceMatches([{ label: "Autumn" }, { label: "Summer" }, { label: "Iris" }], " um ").map((option) => option.label), ["Autumn", "Summer"]);
});

test("Choice: a segmented option may carry its icon; a worded ActionButton still may not (ADR-0115 amendment)", () => {
  const theme = html(createElement(Choice<"light" | "dark">, { name: "theme", label: "Theme", value: "light", onChange: noop, options: [{ value: "light", label: "Light", icon: "light_mode" }, { value: "dark", label: "Dark", icon: "dark_mode" }] }));
  assert.match(theme, /<span class="c-choice" data-choice="theme"><div aria-label="Theme" class="c-segmented"[^>]*role="radiogroup">/);
  assert.equal(theme.match(/class="c-segment"[^>]*><svg/g)?.length, 2, "each option shows its icon");
  assert.doesNotMatch(html(createElement(ActionButton, { action: action("x", "Save", noop, { icon: "save" }) })), /<svg/, "a worded button draws no icon");
});

test("Choice: a list shows the chosen option with its preview, and a listbox whose options say which is chosen", () => {
  const options = (["iris", "autumn", "winter", "spring", "summer"] as const).map((value) => ({ value, label: value, palette: value }));
  const list = html(createElement(Choice<(typeof options)[number]["value"]>, { name: "palette", label: "Palette", value: "autumn", onChange: noop, options }));
  assert.match(list, /data-choice="palette"/);
  assert.match(list, /<button aria-controls="[^"]+" aria-expanded="false" aria-haspopup="listbox" aria-labelledby="[^"]+ [^"]+" class="c-choice-trigger"/);
  assert.match(list, /class="c-choice-face"[^>]*><span aria-hidden="true" class="c-choice-swatch c-choice-preview" data-palette="autumn"><i><\/i><i><\/i><i><\/i><\/span>/, "the trigger shows the chosen palette's preview, its colours from tokens.css");
  assert.match(list, /role="listbox"/);
  assert.equal(list.match(/role="option"/g)?.length, 5);
  assert.equal(list.match(/aria-selected="true"/g)?.length, 1);
  assert.doesNotMatch(list, /c-choice-filter/, "five options need no filter");
  const many = Array.from({ length: 9 }, (_, index) => ({ value: `l${index}`, label: `Language ${index}` }));
  assert.match(html(createElement(Choice<string>, { name: "language", label: "Language", value: "l0", onChange: noop, options: many, grows: true })), /class="c-choice-filter"[^>]*role="combobox"/);
});

test("a dragged panel width stays between the narrowest panel and the screen less its strip", () => {
  assert.equal(clampPanelWidth(100, 1600), PANEL_MIN_WIDTH);
  assert.equal(clampPanelWidth(900, 1600), 900);
  assert.equal(clampPanelWidth(5000, 1600), 1600 - PANEL_PAGE_STRIP);
  assert.equal(clampPanelWidth(900, 420), PANEL_MIN_WIDTH, "a screen narrower than a panel keeps the narrowest panel");
});

test("Dialog and SidePanel: a surface with no Action to confirm draws no footer and closes from its head", () => {
  for (const surface of [Dialog, SidePanel]) {
    const bare = html(createElement(surface, { title: "Keyboard shortcuts", cancel: action("shortcuts.close", "Close", noop) }, "body"));
    assert.doesNotMatch(bare, /c-dialog-foot|c-panel-foot|data-cancel/, "nothing to cancel, so no Cancel");
    assert.match(bare, /<button[^>]*aria-label="Close"[^>]*data-action="shortcuts\.close"|<button[^>]*data-action="shortcuts\.close"[^>]*aria-label="Close"/, "the head's close is the Action's control");
    const started = html(createElement(surface, { title: "Game settings", cancel: action("sheet.close", "Cancel", noop), start: createElement(ActionButton, { action: action("game-settings.defaults", "Restore defaults", noop) }) }));
    assert.match(started, /data-cancel=""/, "a footer start alone still brings Cancel");
  }
});

test("Dialog focus: opens on a field, then the chosen option, then Cancel; closing never scrolls to the opener", () => {
  const root = (present: readonly string[]) => ({ querySelector: (selector: string) => (present.includes(selector) ? selector : null) });
  assert.equal(firstFocus(root([...FIRST_FOCUS])), FIRST_FOCUS[0], "a field comes first");
  assert.equal(firstFocus(root([".c-dialog-body [aria-checked=true]", "[data-cancel] button", ".c-dialog-body button"])), ".c-dialog-body [aria-checked=true]", "a picker opens on its chosen option");
  assert.equal(firstFocus(root(["[data-cancel] button", ".c-dialog-body button"])), "[data-cancel] button", "a confirmation opens on Cancel");
  assert.equal(firstFocus(root([":is(.c-dialog-head, .c-panel-head) button"])), ":is(.c-dialog-head, .c-panel-head) button", "a bare surface opens on its close");
  const calls: unknown[] = [];
  restoreFocus({ isConnected: true, focus: (options) => { calls.push(options); } });
  assert.deepEqual(calls, [{ preventScroll: true }]);
  restoreFocus({ isConnected: false, focus: () => { calls.push("detached"); } });
  assert.equal(calls.length, 1, "a removed opener is left alone");
});

test("SidePanel: every edge of its border is the panel's own, never the browser's dialog border", () => {
  const css = readFileSync(new URL("../src/skins/console/styles/panel.css", import.meta.url), "utf8");
  const rule = css.match(/html\[data-skin="console"\] \.c-panel \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /border-width: 0 0 0 1px;/);
  assert.match(rule, /border-style: solid;/);
});

test("Frame: Home is current on the overview and Worlds is not; Access carries the request count", () => {
  const shell = aShell(aGame(), {
    navigation: [{ id: "worlds", label: "Worlds", href: "#/worlds/mc", current: true }, { id: "access", label: "Access", href: "#/access/users", current: false }, { id: "profile", label: "Profile", href: "#/profile", current: false }],
    page: "worlds",
    overview: { id: "worlds", label: "Home", href: "#/home/mc", current: true },
    requests: 2,
  });
  const items = frameItems(shell);
  assert.deepEqual(items.map((item) => [item.key, item.current]), [["home", true], ["worlds", false], ["access", false], ["profile", false], ["settings", false]]);
  assert.equal(items.find((item) => item.key === "access")?.badge, 2);
  assert.equal(items.at(-1)?.foot, true, "the gear rests at the rail's foot (ADR-0127)");
  assert.equal(frameItems({ ...shell, overview: { ...shell.overview!, current: false } }).find((item) => item.key === "worlds")?.current, true);
});

test("Shell helpers: a world's tab is not a page; operations and outcomes become flashbar items", () => {
  assert.equal(pageKey("#/worlds/mc/survival/metrics"), pageKey("#/worlds/mc/survival"));
  assert.notEqual(pageKey("#/worlds/mc"), pageKey("#/releases/mc"));
  assert.equal(transitionKind("#/worlds/mc", "#/worlds/mc/survival"), "page", "a world's page from the list is a page switch (A1)");
  assert.equal(transitionKind("#/worlds/mc/survival", "#/worlds/mc/cinder/metrics"), "pane", "another world beside the list column moves only the pane (A2)");
  assert.equal(transitionKind("#/worlds/mc/survival", "#/worlds/mc/survival/metrics"), null, "a tab is not a page (A3 instead)");
  assert.equal(transitionKind("#/access/users", "#/access/roles"), "pane");
  assert.equal(transitionKind("#/home/mc", "#/worlds/mc"), "page");
  assert.match(html(createElement(TabPanel, { prefix: "w", id: "wipes" }, "x")), /^<div class="c-settle"><div class="c-settle-body"><div aria-labelledby="w-tab-wipes"/, "the panel sits in a Settle box that eases its height");
  const shell = aShell(aGame(), { flash: { operations: [{ id: "op1", label: "Starting session", worldName: "Survival", worldId: "survival", startedAt: "2026-11-21T10:00:00Z" }] } });
  const items = flashItems(shell, { items: [{ id: 7, message: "Saved", tone: "error" }], dismiss: noop }, null);
  assert.deepEqual(items.map((item) => [item.kind, item.message]), [["busy", "Starting session · Survival"], ["err", "Saved"]]);
  assert.equal(items[0]!.since, "2026-11-21T10:00:00Z");
  assert.equal(flashItems(shell, { items: [], dismiss: noop }, "survival")[0]!.since, undefined, "the world's own page shows its elapsed time once, in the hero");
  assert.equal(elapsed("2026-11-21T10:00:00Z", Date.parse("2026-11-21T10:01:05Z")), "1:05");
  assert.equal(relativeTime("2026-11-21T10:00:00Z", Date.parse("2026-11-21T10:08:00Z")), "8 min ago");
  // Floored, so an age never reads more than the time that has passed (Cosmo 1b).
  const ago = (seconds: number) => relativeTime(0, seconds * 1000);
  assert.equal(ago(59), "just now");
  assert.equal(ago(89), "1 min ago");
  assert.equal(ago(90 * 60), "1 h ago");
  assert.equal(ago(47 * 3600), "47 h ago");
  assert.equal(ago(71 * 3600), "2 d ago");
});

// --- S2 primitives ---------------------------------------------------------------

type Row = Readonly<{ id: string; name: string; players: number; act: ReturnType<typeof action> }>;
const tableRows: Row[] = [{ id: "a", name: "Survival", players: 3, act: action("world.invite", "Invite", noop) }, { id: "b", name: "Cinder", players: 0, act: action("world.invite", "Invite", noop) }];

test("Table: labels once in the header, one end-edge action column, records label their cells", () => {
  const markup = html(createElement(Table<Row>, {
    label: "Worlds",
    rows: tableRows,
    rowKey: (row) => row.id,
    selected: (row) => row.id === "a",
    columns: [
      { id: "name", header: "Name", kind: "lead", render: (row) => createElement("a", { href: `#/${row.id}` }, row.name), sort: "ascending", onSort: noop },
      { id: "players", header: "Players", kind: "num", render: (row) => row.players },
      { id: "actions", header: "Actions", kind: "act", render: (row) => createElement(ActionButton, { action: row.act, size: "sm" }) },
    ],
  }));
  assert.equal((markup.match(/<th /g) ?? []).length, 3, "labels once, in the header");
  assert.match(markup, /aria-sort="ascending"/);
  assert.match(markup, /<button class="c-sort"/);
  assert.match(markup, /<span class="c-sr">Actions<\/span>/);
  assert.match(markup, /class="c-col-num" data-label="Players"/);
  assert.doesNotMatch(markup, /c-col-act" data-label/, "the action column carries no record label");
  assert.match(markup, /<tr class="c-row-selected">/);
  assert.equal((markup.match(/data-action="world.invite"/g) ?? []).length, 2);
  const empty = html(createElement(Table<Row>, { label: "Worlds", rows: [], rowKey: (row) => row.id, columns: [{ id: "n", header: "Name", render: (row) => row.name }], empty: createElement(Empty, { icon: "public", title: "No worlds", size: "sm" }) }));
  assert.match(empty, /<\/table><div class="c-table-empty"><div class="c-empty c-empty-sm" data-layout="centred">/, "the empty state stands under the header, in the box that fills the card (owner rule)");
  assert.doesNotMatch(empty, /<tr class="c-table-empty"/);
  assert.match(html(createElement(Table<Row>, { label: "Worlds", rows: [], loading: true, rowKey: (row) => row.id, columns: [{ id: "n", header: "Name", render: (row) => row.name }] })), /<tbody aria-busy="true"/);
  assert.equal(nextSort("ascending"), "descending");
  assert.equal(nextSort(null), "ascending");
});

test("Table: a row's name is cut on one line at every width, its whole text in the tooltip, as tall as its placeholder", () => {
  const markup = html(createElement(Table<Row>, {
    label: "Worlds",
    rows: tableRows.slice(0, 1),
    rowKey: (row) => row.id,
    columns: [
      { id: "name", header: "Name", kind: "lead", render: (row) => row.name },
      { id: "players", header: "Players", kind: "num", render: (row) => row.players },
    ],
  }));
  assert.match(markup, /<td class="c-col-lead" data-cut="" data-rail="">Survival<\/td>/, "the lead cell offers its own text when it is cut");
  assert.match(markup, /<td class="c-col-num" data-label="Players">/, "other cells are not tooltipped as cut");
  const table = readFileSync(new URL("../src/skins/console/styles/table.css", import.meta.url), "utf8");
  assert.match(table, /\.c-table \.c-col-lead \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
  assert.match(table, /\.c-table:not\(\.c-table-matrix\) \.c-col-lead \{[^}]*width: auto;[^}]*white-space: nowrap;/, "a record's name stays on one line on a phone");
});

test("a row's primary link is a real anchor whose hit area is the row, and inner controls stay above it", () => {
  const markup = html(createElement(Table<Row>, {
    label: "Worlds",
    rows: tableRows.slice(0, 1),
    rowKey: (row) => row.id,
    columns: [
      { id: "name", header: "Name", kind: "lead", render: (row) => createElement("a", { href: `#/${row.id}` }, row.name) },
      { id: "actions", header: "Actions", kind: "act", render: (row) => createElement(ActionButton, { action: row.act, size: "sm" }) },
    ],
  }));
  assert.match(markup, /<td class="c-col-lead" data-cut="" data-rail=""><a href="#\/a">Survival<\/a><\/td>/, "the link is an anchor in the lead cell");
  assert.match(markup, /<td class="c-col-act"[^>]*><button[^>]*data-action="world.invite"/, "the action is a button in its own cell, not inside the link");
  const table = readFileSync(new URL("../src/skins/console/styles/table.css", import.meta.url), "utf8");
  assert.match(table, /\.c-table \.c-col-lead a::after \{\s*position: absolute;\s*inset: 0;/, "the lead link covers the row at every width");
  assert.match(table, /\.c-table tr \{\s*position: relative;/, "the row is the containing block");
  assert.match(table, /\.c-table :is\(button, \.c-select, label, input, \[data-tip\]:not\(\[data-through\]\), \.c-copy, a\.c-btn\)[^{]*\{\s*position: relative;\s*z-index: 1;/, "controls stay above the row link; a mark marked data-through lets a press reach the row");
  const tracks = readFileSync(new URL("../src/skins/console/styles/tracklist.css", import.meta.url), "utf8");
  // A track title is the row's link or, opening its row in place, its button (ADR-0096).
  assert.match(tracks, /\.c-tracklist-row :is\(a, button\)\.c-track-title::after \{\s*position: absolute;\s*inset: 0;/);
  assert.match(tracks, /\.c-tracklist-row :is\(button:not\(\.c-track-title\), \.c-select, label, input, \[data-tip\]:not\(\[data-through\], \.c-track-title\), \.c-copy, a\.c-btn, a:not\(\.c-track-title\)\) \{\s*position: relative;\s*z-index: 1;/);
  // The address glyph only names its network, so a press on it opens the row; its copy button keeps its own action.
  assert.match(html(createElement(Address, { address: { value: "1.2.3.4:25565", connectivity: "zerotier", network: "ZeroTier network." }, copy: true })), /class="c-address-glyph" data-through=""/);
});

test("TrackList: one grid of shared tracks, the header once, rows as table rows", () => {
  const markup = html(createElement(TrackList<Row>, {
    label: "Operations",
    rows: tableRows,
    rowKey: (row) => row.id,
    tracks: [
      { id: "what", header: "Operation", width: "minmax(0, 1fr)", kind: "stack", render: (row) => createElement(TrackTitle, { title: row.name, href: "#/x", line: "op-1", compactLine: "3 min" }) },
      { id: "for", header: "Running for", width: "120px", kind: "optional", render: () => "3 min" },
      { id: "act", header: "Actions", width: "auto", kind: "end", quietHeader: true, render: (row) => createElement(ActionButton, { action: row.act, size: "sm" }) },
    ],
  }));
  assert.match(markup, /role="table"/);
  assert.match(markup, /--c-tracks:minmax\(0, 1fr\) 120px auto;--c-tracks-compact:minmax\(0, 1fr\) auto/);
  assert.equal((markup.match(/role="columnheader"/g) ?? []).length, 3);
  assert.equal((markup.match(/role="row"/g) ?? []).length, 3);
  assert.match(markup, /c-track c-track-optional/);
  assert.match(markup, /<a class="c-track-title" href="#\/x">Survival<\/a>/);
});

test("TrackList loading: each cell's placeholder is what the cell holds, so a row loads at its loaded height", () => {
  const markup = html(createElement(TrackList<Row>, {
    label: "Placeholder cells",
    loading: true,
    rows: [],
    rowKey: (row) => row.id,
    tracks: [
      { id: "picture", header: "Picture", width: "auto", kind: "plain", quietHeader: true, placeholder: createElement(AvatarSkeleton), render: () => null },
      { id: "what", header: "Operation", width: "minmax(0, 1fr)", kind: "stack", render: (row) => row.name },
      { id: "when", header: "When", width: "auto", kind: "end", render: () => "3 min ago" },
      { id: "act", header: "Actions", width: "auto", kind: "end", control: true, quietHeader: true, render: (row) => createElement(ActionButton, { action: row.act, size: "sm" }) },
    ],
  }));
  const row = markup.split('class="c-tracklist-row"')[1] ?? "";
  const cells = row.split('role="cell"').slice(1);
  assert.equal(cells.length, 4);
  assert.match(cells[0], /^>.*?class="c-skeleton" style="width:34px;height:34px"/, "a picture's placeholder is the avatar's square");
  assert.match(cells[1], /<span class="c-track-line"><span aria-hidden="true" class="c-skeleton c-skeleton-text"/, "a stack's second line stands in the secondary line's type");
  assert.match(cells[2], /^>.*?c-skeleton c-skeleton-text/, "an end cell of words is one line");
  assert.doesNotMatch(cells[2], /--c-ctl-sm/);
  assert.match(cells[3], /height:var\(--c-ctl-sm\)/, "an end cell that holds a control is a control's height");
  assert.equal(html(createElement(TrackList<Row>, { label: "Placeholder cells", rows: [], rowKey: (row) => row.id, empty: null, tracks: [{ id: "what", header: "What", width: "1fr", render: (row) => row.name }] })), "", "an empty list with empty={null} shows nothing");
});

test("Decision: every request row decides the same way, two named icon buttons of one style", () => {
  const markup = html(createElement(Decision, {
    approve: action("access.approve", "Approve", noop, { icon: "check" }),
    dismiss: action("access.dismiss", "Dismiss", noop, { icon: "close" }),
  }));
  assert.match(markup, /^<span class="c-decide">/);
  for (const [id, name] of [["access.approve", "Approve"], ["access.dismiss", "Dismiss"]]) {
    assert.match(markup, new RegExp(`<button[^>]*aria-label="${name}"[^>]*data-action="${id}"|<button[^>]*data-action="${id}"[^>]*aria-label="${name}"`), `${name} is a named icon button`);
  }
  for (const screen of ["Access.tsx"]) {
    const source = readFileSync(new URL(`../src/skins/console/${screen}`, import.meta.url), "utf8");
    assert.match(source, /<Decision approve=/, `${screen} draws its request rows' decision with Decision`);
  }
});

test("Loading lists keep their rows' shape: a one-line stack holds the compact line its title has, an action column holds its controls", () => {
  const stack = (lines: 1 | 2, compactLine?: boolean) => html(createElement(TrackList<Row>, {
    label: `Methods ${lines} ${compactLine}`,
    loading: true,
    rows: [],
    rowKey: (row) => row.id,
    tracks: [
      { id: "what", header: "Method", width: "minmax(0, 1fr)", kind: "stack", lines, compactLine, render: () => "" },
      { id: "when", header: "Added", width: "120px", kind: "optional", render: () => "" },
    ],
  }));
  // A title with a compact line shows it under 1024px; the placeholder draws it too. A title without one does not.
  assert.match(stack(1, true), /<span class="c-track-line c-track-compact"><span aria-hidden="true" class="c-skeleton c-skeleton-text"/);
  assert.doesNotMatch(stack(1), /c-track-compact/, "a one-line title with no compact line keeps one line, whatever tracks are optional");
  assert.doesNotMatch(stack(2), /c-track-compact/);
  const table = html(createElement(Table<Row>, {
    label: "Backups first visit",
    loading: true,
    rows: [],
    rowKey: (row) => row.id,
    columns: [
      { id: "name", header: "Name", kind: "lead", render: (row) => row.name },
      { id: "act", header: "Actions", kind: "act", render: () => "" },
    ],
  }));
  // With no earlier visit, the action column holds one block as wide as two small controls.
  assert.equal(table.match(/<td class="c-col-act"[^>]*><span aria-hidden="true" class="c-skeleton" style="width:var\(--c-act-w, calc\(2 \* var\(--c-ctl-sm\)\)\);height:var\(--c-ctl-sm\)"><\/span><\/td>/g)?.length, 3);
});

test("ListColumn: a filter field, chips with counts, the current row marked", () => {
  const markup = html(createElement(ListColumn, {
    label: "Worlds of Minecraft",
    filter: { value: "", set: noop, placeholder: "Filter worlds" },
    chips: [{ id: "all", label: "All", count: 2, pressed: true, onPress: noop }],
    groups: [{ id: "g", items: [
      createElement(ListItemWorld, { key: "a", href: "#/a", current: true, name: "Survival", players: 3, hosting: "Fleet", status: { kind: "ok", label: "Online" }, line: "1.2 · wipe #2" }),
      createElement(ListItemPerson, { key: "p", href: "#/p", current: false, name: "Jordan", meta: "Viewer", account: "@jordan", accountIcon: "send" }),
    ] }],
  }));
  assert.match(markup, /<nav aria-label="Worlds of Minecraft" class="c-lcol">/);
  assert.match(markup, /aria-label="Filter worlds"/);
  assert.match(markup, /aria-pressed="true" class="c-lcol-chip"/);
  assert.match(markup, /aria-current="true" class="c-listitem c-listitem-world"/);
  assert.match(markup, /c-listitem c-listitem-person/);
});

test("DetailList: every value kind, hints after the value, explanations as tooltips, keys left out", () => {
  const markup = html(createElement(DetailList, {
    omit: ["observed"],
    spans: { address: "w2" },
    details: [
      { key: "session", label: "Session", value: { type: "status", status: { kind: "ok", label: "Online" } }, explain: "One at a time" },
      { key: "observed", label: "Last observed", value: { type: "time", at: "2026-11-21T10:00:00Z" } },
      { key: "world-id", label: "World ID", value: { type: "text", text: "survival", mono: true }, copy: "survival" },
      { key: "release", label: "Release", value: { type: "release", active: "1.2", desired: "1.3" } },
      { key: "address", label: "Address", value: { type: "address", address: { value: "1.2.3.4:25565", connectivity: "raw", network: "Public address." } } },
      { key: "preset", label: "Preset", value: { type: "preset", name: "Industrial", source: { commit: "abcdef0", short: "abcdef0", href: "https://x" } } },
      { key: "launched", label: "Launched", value: { type: "time", at: null } },
      { key: "players", label: "Players online", value: { type: "number", value: 3 } },
      { key: "wipe", label: "Current wipe", value: { type: "absent", text: "No wipes yet" }, hint: "Changed", hintAttention: true },
    ],
  }));
  assert.match(markup, /<dl class="c-detail c-detail-four">/);
  assert.doesNotMatch(markup, /Last observed/, "a fact shown elsewhere is left out by key");
  assert.match(markup, /aria-label="One at a time"[^>]*data-tip="One at a time"/);
  assert.match(markup, /aria-label="Copy World ID"/);
  assert.match(markup, /data-tip="Desired 1.3"/);
  assert.match(markup, /c-detail-item c-span-w2/);
  assert.match(markup, /@abcdef0/);
  assert.match(markup, /c-detail-hint c-tone-warn/);
  assert.match(markup, /<span class="c-faint">—<\/span>/, "an unknown time is a dash");
});

test("Address, Copy, Person and Indicator: one line, names for every icon", () => {
  const address = html(createElement(Address, { address: { value: "1.2.3.4:25565", connectivity: "zerotier", network: "ZeroTier network." }, copy: true }));
  assert.match(address, /aria-label="ZeroTier network."[^>]*role="img"/);
  assert.doesNotMatch(address, />ZeroTier network\.</, "the network is a tooltip, never a line");
  assert.match(address, /aria-label="Copy address"/);
  assert.match(html(createElement(Copy, { value: "x", what: "world ID" })), /data-tip="Copy"/);
  const person = html(createElement(Person, { name: "Jordan Example", detail: "@jordan", detailIcon: "send" }));
  assert.match(person, /<span aria-hidden="true" class="c-avatar c-avatar-sm" data-hue="[1-6]">JE<\/span>/);
  assert.match(person, /c-person-detail/);
  assert.match(html(createElement(Indicator, { status: { kind: "ok", label: "Granted" } })), /aria-label="Granted" class="c-indicator c-tone-ok" data-status="ok" role="img" data-tip="Granted" tabindex="0"/);
});

test("Segmented: a choice's meaning is its tooltip", () => {
  const seg = html(createElement(Segmented<"haiku" | "sonnet">, { label: "Model", options: [{ value: "haiku", label: "Haiku", hint: "Fast and cheap" }, { value: "sonnet", label: "Sonnet" }], value: "haiku", onChange: noop }));
  assert.match(seg, /class="c-segment" data-tip="Fast and cheap"/);
  assert.doesNotMatch(seg.slice(seg.indexOf("Sonnet") - 120), /data-tip/);
});

test("Segmented: a track that overflows scrolls by contract, and the chosen segment is brought into view", () => {
  const seg = html(createElement(Segmented<"a" | "b">, { label: "Palette", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "a", onChange: noop }));
  assert.match(seg, /<div aria-label="Palette" class="c-segmented" data-scroll="expected" role="radiogroup">/);
  assert.equal(scrollToShow({ scrollLeft: 0, clientWidth: 296 }, { offsetLeft: 300, offsetWidth: 89 }), 93, "a segment past the end edge scrolls in");
  assert.equal(scrollToShow({ scrollLeft: 93, clientWidth: 296 }, { offsetLeft: 5, offsetWidth: 51 }), -88, "one before the start edge scrolls back");
  assert.equal(scrollToShow({ scrollLeft: 0, clientWidth: 296 }, { offsetLeft: 60, offsetWidth: 86 }), 0, "one already in view stays");
});

test("HostLog: a game's own line has no time of ours, and a whole log is the tall variant", () => {
  const markup = html(createElement(HostLog, { label: "World A: game log", rows: [{ id: "a", at: null, text: "[12:00:01] Done", tone: "plain" }], tall: true }));
  assert.match(markup, /data-size="tall"/);
  assert.doesNotMatch(markup, /<time/);
  assert.match(markup, /\[12:00:01\] Done/);
});

test("Segmented and Tabs: one value chosen, tied to its panel", () => {
  const seg = html(createElement(Segmented<"24h" | "7d">, { label: "Range", options: [{ value: "24h", label: "24 hours" }, { value: "7d", label: "7 days" }], value: "7d", onChange: noop }));
  assert.match(seg, /role="radiogroup"/);
  assert.match(seg, /aria-checked="true" class="c-segment" role="radio" tabindex="0" type="button"><span>7 days/);
  const tabs = html(createElement(Tabs<"details" | "wipes">, { label: "World sections", prefix: "w", tabs: [{ id: "details", label: "Details" }, { id: "wipes", label: "Wipes", count: 2 }], value: "wipes", onChange: noop }));
  assert.match(tabs, /role="tablist"/);
  assert.match(tabs, /aria-controls="w-panel-wipes" aria-selected="true" class="c-tab" id="w-tab-wipes" role="tab" tabindex="0"/);
  assert.match(tabs, /c-tab-count">2/);
  assert.match(html(createElement(TabPanel, { prefix: "w", id: "wipes" }, "x")), /aria-labelledby="w-tab-wipes" class="c-tabpanel" id="w-panel-wipes" role="tabpanel"/);
});

test("Tabs: a tab is a word and its count, with no icon (ADR-0115)", () => {
  const tabs = html(createElement(Tabs<"details" | "metrics">, { label: "World sections", prefix: "w", tabs: [{ id: "details", label: "Details" }, { id: "metrics", label: "Metrics", count: 3 }], value: "details", onChange: noop }));
  assert.equal(tabs.match(/aria-controls="w-panel-/g)?.length, 2);
  assert.doesNotMatch(tabs, /<svg/);
});

test("TextArea: a monospaced block that never wraps, tied to its Field like any control", () => {
  const markup = html(createElement(Field, { label: "Contents", error: "Too long." }, createElement(TextArea, { value: "a = 1", onChange: noop })));
  const id = markup.match(/<label class="c-field-label" for="([^"]+)"/)?.[1];
  assert.ok(id);
  assert.match(markup, /<textarea class="c-textarea c-mono"/);
  assert.match(markup, new RegExp(`id="${id}" aria-invalid="true" aria-describedby="${id}-error"`));
  assert.match(markup, /spellCheck|spellcheck="false"/i);
  assert.match(html(createElement(TextArea, { "aria-label": "Contents of config/a.toml", value: "", onChange: noop })), /aria-label="Contents of config\/a\.toml"/);
  assert.match(html(createElement(TextArea, { "aria-label": "Contents", fill: true, value: "", onChange: noop })), /class="c-textarea c-mono c-textarea-fill"/);
});

test("Fields: a label tied to its control, an error tied with aria-describedby", () => {
  const markup = html(createElement(Field, { label: "Player limit", error: "A whole number from 1 to 100." }, createElement(TextInput, { value: "500", onChange: noop })));
  const id = markup.match(/<label class="c-field-label" for="([^"]+)"/)?.[1];
  assert.ok(id);
  assert.match(markup, new RegExp(`id="${id}" aria-invalid="true" aria-describedby="${id}-error"`));
  assert.match(markup, new RegExp(`<span class="c-field-error" id="${id}-error">A whole number`));
  assert.match(html(createElement(Field, { label: "Role" }, createElement(Select, { options: [{ value: "viewer", label: "Viewer" }], value: "viewer", onChange: noop }))), /c-select-chevron/);
  const toggle = html(createElement(Toggle, { action: action("game-settings.pvp", "PvP", noop, { disabled: true, hint: "Saving" }), checked: true }));
  assert.match(toggle, /aria-disabled="true" aria-label="PvP" data-action="game-settings.pvp" role="switch" type="checkbox" checked=""/);
  assert.match(toggle, /data-tip="Saving"/);
  assert.match(html(createElement(Checkbox, { checked: "mixed", onChange: noop, label: "Select all", labelHidden: true })), /aria-checked="mixed" aria-label="Select all"/);
});

test("Field group: a group that names itself gets the caption once, never a label of one input", () => {
  const markup = html(createElement(Field, { label: "Hosting", group: true }, createElement("div", { role: "radiogroup", "aria-label": "Hosting" })));
  assert.match(markup, /<span aria-hidden="true" class="c-field-label">Hosting<\/span>/);
  assert.doesNotMatch(markup, /<label/);
  assert.match(markup, /role="radiogroup" aria-label="Hosting"/, "the group keeps its own name");
});

test("FilterBar: tokens with remove buttons, a combobox, matches only while filtering, Clear from two tokens", () => {
  const props = { label: "Filter worlds", properties: [{ id: "hosting", label: "Hosting", values: [{ value: "Fleet", count: 2 }] }], onChange: noop, matches: 1 };
  const none = html(createElement(FilterBar, { ...props, tokens: [] }));
  assert.match(none, /role="combobox"/);
  assert.doesNotMatch(none, /matches?</);
  const one = html(createElement(FilterBar, { ...props, tokens: [{ property: "hosting", value: "Fleet" }] }));
  assert.match(one, /aria-label="Remove Hosting Fleet"/);
  assert.match(one, />1 match</);
  assert.doesNotMatch(one, /data-action="filter.clear"/);
  assert.match(html(createElement(FilterBar, { ...props, tokens: [{ property: "hosting", value: "Fleet" }, { property: null, value: "pine" }] })), /data-action="filter.clear"/);
  assert.doesNotMatch(none, /<input[^>]* disabled/);
  assert.match(html(createElement(FilterBar, { ...props, tokens: [], disabled: true })), /<input[^>]* disabled/, "a bar over rows still loading is not typed into");
  const rows = [{ name: "Hollow Pines", hosting: "Fleet" }, { name: "Survival", hosting: "Persistent" }];
  assert.deepEqual(applyFilter(rows, [{ property: "hosting", value: "Fleet" }, { property: null, value: "PINE" }], (row, id) => row[id as "hosting"], (row) => row.name).map((row) => row.name), ["Hollow Pines"]);
});

test("MarkedText: the text is cut first and its one mark follows it", () => {
  const marked = html(createElement(MarkedText, { text: "minecraft-vanilla", mark: createElement(Indicator, { status: { kind: "absent", label: "Preset removed" } }) }));
  assert.match(marked, /^<span class="c-marked"><span class="c-marked-text" data-cut="minecraft-vanilla">minecraft-vanilla<\/span><span aria-label="Preset removed"/);
  assert.equal(html(createElement(MarkedText, { text: "plain", mark: false })), '<span class="c-marked"><span class="c-marked-text" data-cut="plain">plain</span></span>');
});

test("Tiles, Pager, preferences, skeleton rows and the stat card", () => {
  const tiles = html(createElement(Tiles, { label: "Worlds by state" }, createElement(Tile, { status: { kind: "ok", label: "Online" }, count: 0, pressed: false, onPress: noop })));
  assert.match(tiles, /aria-pressed="false" class="c-tile" disabled=""/, "a state no world holds cannot be pressed");
  assert.equal(html(createElement(Pager, { page: 1, pages: 1, onPage: noop })), "", "one page draws no pager");
  const pager = html(createElement(Pager, { page: 5, pages: 9, onPage: noop }));
  assert.match(pager, /aria-current="page" aria-label="Page 5"/);
  assert.match(pager, /…/);
  // The button reset leaves text at its start: a page number is centred in its mark.
  const tilesSheet = readFileSync(new URL("../src/skins/console/styles/tiles.css", import.meta.url), "utf8");
  assert.match(tilesSheet, /\.c-pager-page \{[^}]*place-items: center;/);
  assert.deepEqual(pageOf([1, 2, 3, 4, 5], 9, 2), { rows: [5], page: 3, pages: 3 });
  const prefs = html(createElement(TablePreferences, { pageSize: { value: 25, set: noop } }));
  assert.match(prefs, /aria-haspopup="menu"/);
  assert.match(prefs, /role="menuitemradio"/);
  // The preferences are the shared Menu (a top-layer popover), one checked radio per group.
  assert.match(prefs, /class="c-menu c-popover" data-layer="menu"[^>]*popover="manual"/);
  assert.equal(prefs.match(/aria-checked="true"/g)?.length, 2);
  assert.match(prefs, /aria-checked="true"[^>]*data-action="table.page-size.25"/);
  assert.doesNotMatch(prefs, /c-prefs/);
  const stat = html(createElement(StatCard, { label: "CPU", value: null }));
  assert.match(stat, /<section aria-label="CPU" class="c-card c-card-(cell|panel) c-stat"/);
  assert.match(stat, /—/);
});

// --- review pass 1 ---------------------------------------------------------------

test("MenuButton and ActionButton: a trigger says it opens a menu in the static markup; a row button can carry its own name", () => {
  const markup = html(createElement(MenuButton, { id: "worlds.bulk", label: "Actions", groups: [{ actions: [action("session.start", "Start", noop)] }] }));
  assert.match(markup, /aria-controls="[^"]+" aria-expanded="false" aria-haspopup="menu"[^>]*data-action="worlds.bulk"/);
  assert.match(markup, /data-action="session.start"/, "the menu's Actions are in the markup while it is closed");
  assert.match(html(createElement(ActionButton, { action: action("whitelist.remove.Taylor", "Remove", noop, { icon: "close" }), iconOnly: true, name: "Remove Taylor" })), /aria-label="Remove Taylor"/);
  assert.match(html(createElement(LinkButton, { href: "#/worlds/mc", label: "Table view", icon: "table_rows", iconOnly: true })), /aria-label="Table view" class="c-btn c-btn-default c-btn-icon" data-tip="Table view"/);
});


test("SplitPage, list items with icons and the compact-only track line", () => {
  const split = html(createElement(SplitPage, { list: "list", selected: true }, "pane"));
  assert.match(split, /<div class="c-split" data-selected="true"><div class="c-split-list">list<\/div><div class="c-split-pane" data-pane="">pane<\/div><\/div>/);
  const item = html(createElement(ListItemIcon, { href: "#/access/roles", current: false, icon: "admin_panel_settings", name: "Roles" }));
  assert.match(item, /c-listitem-icon/);
  assert.doesNotMatch(item, /c-avatar/, "a place is not a person: no initials");
  assert.match(html(createElement(ListItemWorld, { href: "#", current: false, name: "R", players: null, hosting: "", status: { kind: "ok", label: "Online" }, line: "", standalone: true })), /c-listitem-slot c-listitem-standalone/);
  const compact = html(createElement(TrackTitle, { title: "Password", compactLine: "a@example.com" }));
  assert.match(compact, /<span class="c-track-line c-track-compact">a@example.com<\/span>/, "only the narrow layout draws a second line");
});

test("Notice detail as a tooltip, the dialog footer start, a card's meta, an icon indicator and a tick", () => {
  const notice = html(createElement(Notice, { notice: { id: "port", tone: "warning", title: "The game port is public.", description: "Set a password." }, detail: "tooltip" }));
  assert.match(notice, /aria-label="Set a password." class="c-notice-more" role="img" data-tip="Set a password." tabindex="0"/);
  assert.doesNotMatch(notice, /c-notice-detail/);
  const panel = html(createElement(SidePanel, { title: "Game settings", cancel: action("sheet.close", "Cancel", noop), start: createElement(ActionButton, { action: action("game-settings.defaults", "Restore defaults", noop) }) }));
  assert.ok(panel.indexOf("c-dialog-start") < panel.indexOf('data-action="sheet.close"'), "the start slot comes before Cancel");
  assert.match(html(createElement(Card, { title: "Online now", count: 1, meta: "3 players" }, "x")), /<\/h2><span class="c-card-meta">3 players<\/span>/);
  assert.match(html(createElement(Indicator, { icon: "bolt", label: "Fleet" })), /aria-label="Fleet" class="c-indicator c-indicator-quiet"/);
  assert.match(html(createElement(Tick, { value: 3 })), /<span class="c-tick">3<\/span>/);
  assert.match(html(createElement(Tick, { value: null })), /—/);
});

test("DetailList: facts that wrap leave no cell empty, by one rule for two, fit and band", () => {
  // Every row reaches the end edge because each fact grows; a lone fact takes its row by the same rule.
  const sheet = readFileSync(new URL("../src/skins/console/styles/detail.css", import.meta.url), "utf8").replace(/\s+/g, " ");
  const rule = (selector: string) => sheet.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";
  assert.match(sheet, /\.c-detail-two, html\[data-skin="console"\] \.c-detail-fit, html\[data-skin="console"\] \.c-detail-band \{ display: flex; flex-wrap: wrap; \}/);
  for (const [kind, basis] of [["two", "calc((100% - var(--c-detail-gap-x)) / 2)"], ["fit", "220px"], ["band", "200px"]]) {
    assert.match(rule(`.c-detail-${kind} > .c-detail-item`), new RegExp(`flex: 1 1 ${basis.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")};`), `${kind}: its facts grow from ${basis}`);
  }
  assert.match(rule(":is(.c-detail-two, .c-detail-fit, .c-detail-band) > :is(.c-span-w2, .c-span-full)"), /flex-basis: 100%;/, "a wide fact starts at the whole row");
  assert.doesNotMatch(sheet, /nth-child\(odd\)/, "no position-counted odd-last rule is left");
});

test("DetailList: a hint is its own faint line, and a span is named by key, never by a label", () => {
  const markup = html(createElement(DetailList, {
    spans: { operation: "full" },
    details: [
      { key: "host", label: "Compute host", value: { type: "status", status: { kind: "ok", label: "Running" } }, hint: "Shared game host · m7i-flex.large in eu-central-1a" },
      { key: "operation", label: "Operation", value: { type: "text", text: "Starting session" } },
    ],
  }));
  assert.match(markup, /<span class="c-detail-value">.*Running.*<\/span><span class="c-detail-hint" data-tip="Shared game host · m7i-flex.large in eu-central-1a" tabindex="0"><span class="c-detail-hint-text">/);
  assert.match(markup, /c-detail-item c-span-full/);
});

test("A8 and A9 reach the counts and the rows: tiles and card counts tick, and a page hands its own arrivals to a table", () => {
  assert.match(html(createElement(Tile, { status: { kind: "ok", label: "Online" }, count: 2, pressed: false, onPress: noop })), /<span class="c-tick c-tile-count">2<\/span>/);
  assert.match(html(createElement(Card, { title: "Online now", count: 1 }, "x")), /<span class="c-count"><span class="c-tick">1<\/span><\/span>/);
  const markup = html(createElement(Table<Row>, { label: "Worlds", rows: tableRows, rowKey: (row) => row.id, arrivals: new Set(["b"]), columns: [{ id: "n", header: "Name", render: (row) => row.name }] }));
  assert.match(markup, /<tr class="c-arrived"><td[^>]*>Cinder/, "the row the page says arrived is marked");
  assert.doesNotMatch(markup, /<tr class="c-arrived"><td[^>]*>Survival/);
  const list = html(createElement(TrackList<Row>, { label: "Ops", rows: tableRows, rowKey: (row) => row.id, arrivals: new Set(["a"]), tracks: [{ id: "n", header: "Name", width: "1fr", render: (row) => row.name }] }));
  assert.match(list, /class="c-tracklist-row c-arrived" data-from="1024" data-layout="one-line" role="row"><span class="c-track" data-rail="" role="cell">Survival/);
});

test("a prose text area wraps in the body font and is spell-checked; a file's stays mono and unchecked", () => {
  assert.match(html(createElement(TextArea, { "aria-label": "Message", prose: true, value: "", onChange: noop })), /class="c-textarea c-textarea-prose"[^>]*spellCheck="true"|class="c-textarea c-textarea-prose"[^>]*spellcheck="true"/i);
  assert.match(html(createElement(TextArea, { "aria-label": "File", value: "", onChange: noop })), /class="c-textarea c-mono"/);
});

test("a track title that opens its row in place is a button, marked when its row is open", () => {
  const markup = html(createElement(TrackTitle, { title: "Why the lag?", action: action("assistant.open.c1", "Why the lag?", noop), current: true }));
  assert.match(markup, /<button aria-current="true" class="c-track-title" data-action="assistant\.open\.c1" type="button">Why the lag\?<\/button>/);
});

test("GameGlyph: the tint it names and the mark its game draws, hidden from assistive technology, the code's letter otherwise", () => {
  const drawn = renderToStaticMarkup(createElement(GameGlyph, { game: { code: "GA", presentation: { tint: "teal", scene: null, mark: { viewBox: "0 0 512 512", d: "M12 8.5h1" } } } }));
  assert.match(drawn, /aria-hidden="true"/);
  assert.match(drawn, /class="c-glyph c-glyph-md c-glyph-tint-teal"/);
  assert.match(drawn, /<svg[^>]*><path d="M12 8\.5/);
  const unknown = renderToStaticMarkup(createElement(GameGlyph, { game: { code: "GB", presentation: { tint: "plum", scene: null } } }));
  assert.match(unknown, /class="c-glyph c-glyph-md"/, "a tint this skin does not know stays neutral");
  assert.match(unknown, /<span class="c-glyph-letter">G<\/span>/);
  assert.doesNotMatch(unknown, /<svg/);
});

test("Menu: a pointer open focuses the menu, a keyboard open the chosen or first enabled item, and arrows wrap from either", () => {
  const item = (checked?: boolean, disabled?: boolean) => ({ getAttribute: (name: string) => (name === "aria-checked" ? (checked === undefined ? null : String(checked)) : name === "aria-disabled" && disabled ? "true" : null) });
  assert.equal(openFocus(false, [item(), item()]), null, "a pointer or touch open leaves no item looking chosen");
  assert.equal(openFocus(true, [item(false), item(true), item(false)]), 1, "the chosen radio item");
  assert.equal(openFocus(true, [item(undefined, true), item(), item()]), 1, "the first enabled item");
  assert.equal(openFocus(true, []), 0);
  // From the menu itself (index -1): Down to the first item, Up to the last.
  assert.equal(menuStep(-1, 5, 1), 0);
  assert.equal(menuStep(-1, 5, -1), 4);
  assert.equal(menuStep(0, 5, -1), 4);
  assert.equal(menuStep(4, 5, 1), 0);
});

test("A leaving stack keeps a departed item in its place until its collapse ends, and lets a returning one stay", () => {
  const key = (item: string) => item;
  const first = nextLeaving(new Map(), ["a", "b", "c"], ["a", "c"], key);
  assert.equal(first.added, true);
  assert.deepEqual(stackOf(["a", "c"], first.leaving), [{ item: "a", leaving: false }, { item: "b", leaving: true }, { item: "c", leaving: false }]);
  // "b" comes back while "c" leaves in the same change: "c" is a new departure, "b" no longer leaves.
  const second = nextLeaving(first.leaving, ["a", "c"], ["a", "b"], key);
  assert.equal(second.added, true, "a new departure starts its own collapse time");
  assert.deepEqual([...second.leaving.keys()], ["c"]);
  assert.equal(nextLeaving(second.leaving, ["a", "b"], ["a", "b"], key).added, false);
});

test("A table's remembered widths come back only for the same columns at the same width", () => {
  const known = { table: 980, columns: [204, 85, 140, 230, 322], act: 300 };
  assert.equal(restoredTracks(known, 5, 980.6), known);
  assert.equal(restoredTracks(known, 5, 360), null, "a desktop width never reaches a phone's placeholder");
  assert.equal(restoredTracks(known, 4, 980), null, "another column set starts afresh");
  assert.equal(restoredTracks(undefined, 5, 980), null);
});

test("SourceRef: the repository or the console and the short revision in mono, a GitHub commit linked, cut to its cell", () => {
  const github = sourceView({ kind: "github-snapshot", repository: "https://github.com/example/presets", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" });
  const plain = html(createElement(SourceRef, { source: github, link: false }));
  assert.match(plain, /^<span class="c-mono c-faint c-source" data-tip="https:\/\/github.com\/example\/presets@7f3c19ab4d0e52b8916cfa07d5e483126bd90af5">example\/presets@7f3c19a<\/span>$/);
  const linked = html(createElement(SourceRef, { source: github, bare: true }));
  assert.match(linked, /^<a class="c-mono c-source" href="https:\/\/github.com\/example\/presets\/commit\/7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" rel="noreferrer" target="_blank"[^>]*>@7f3c19a<\/a>$/);
  const console = html(createElement(SourceRef, { source: sourceView({ kind: "panel", revision: "c4f1a07e93b25d68e1f04a9c3b7d2e5f8a61c09d4e7b3f25a8c06d91e4b7f3a2" }), bare: true }));
  assert.match(console, /^<span class="c-mono c-faint c-source" data-tip="console c4f1a07e[0-9a-f]+">console@c4f1a07<\/span>$/);
  const sheet = readFileSync(new URL("../src/skins/console/styles/source.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-source \{[^}]*max-width: 100%;[^}]*text-overflow: ellipsis;/);
  for (const screen of ["Releases.tsx", "tabs/Releases.tsx", "ui/DetailList.tsx"]) {
    assert.match(readFileSync(new URL(`../src/skins/console/${screen}`, import.meta.url), "utf8"), /<SourceRef /, `${screen} draws a preset's source with SourceRef`);
  }
});

test("Shell: another page starts at the top; a tab, a pane, the first view and Back or Forward keep the place", () => {
  assert.equal(startsAtTop("worlds/mc/world", "home/mc", false), true, "a page switch starts at the top (F5)");
  assert.equal(startsAtTop("worlds/mc/world", "worlds/mc/world", false), false, "a tab or another world keeps the reader's place");
  assert.equal(startsAtTop(null, "home/mc", false), false, "the first view keeps what the browser restored");
  assert.equal(startsAtTop("worlds/mc/world", "home/mc", true), false, "Back and Forward keep the place the browser restores");
});

test("Menu: an item is one line; what it does is its tooltip, and a refusal reason comes first", () => {
  const markup = html(createElement(MenuButton, { id: "world.more", label: "More", groups: [{ actions: [
    action("world.archive", "Archive", noop, { icon: "archive", detail: "Stops, backs up, hides from sessions" }),
    action("world.promote", "Update release", noop, { disabled: true, detail: "Refused while players are online" }),
    action("world.wipe", "Start a new wipe", noop, { disabled: true, hint: "Your role cannot wipe", detail: "From Industrial 1.3" }),
  ] }] }));
  assert.doesNotMatch(markup, /c-menu-end/, "no detail line beside the label");
  assert.match(markup, /data-action="world.archive"[^>]*data-tip="Stops, backs up, hides from sessions"/);
  assert.match(markup, /data-action="world.promote"[^>]*data-tip="Refused while players are online"/);
  assert.match(markup, /data-action="world.wipe"[^>]*data-tip="Your role cannot wipe"/, "the refusal reason before the detail");
  assert.equal(menuTip(action("x", "X", noop)), undefined, "an item with nothing to add has no tooltip");
});

test("Table and TrackList: a column blank in every loaded row is not drawn; a header of quiet labels is not drawn", () => {
  const columns = [
    { id: "name", header: "Name", kind: "lead" as const, render: (row: Row) => row.name },
    { id: "note", header: "Note", blank: () => true, render: () => "—" },
  ];
  const table = html(createElement(Table<Row>, { label: "Worlds", rows: tableRows, rowKey: (row) => row.id, columns }));
  assert.doesNotMatch(table, />Note</);
  assert.equal((table.match(/<th /g) ?? []).length, 1);
  assert.match(html(createElement(Table<Row>, { label: "Worlds", rows: [], loading: true, rowKey: (row) => row.id, columns })), />Note</, "kept while the rows load");
  const kept = html(createElement(Table<Row>, { label: "Worlds", rows: tableRows, rowKey: (row) => row.id, columns: [columns[0]!, { ...columns[1]!, blank: (row: Row) => row.id === "a" }] }));
  assert.match(kept, />Note</, "a column with one value stays");
  const list = html(createElement(TrackList<Row>, {
    label: "Downloads",
    rows: tableRows,
    rowKey: (row) => row.id,
    tracks: [
      { id: "source", header: "Source", width: "minmax(0, 1fr)", blank: () => true, render: () => null },
      { id: "act", header: "Download", width: "auto", kind: "end", quietHeader: true, render: (row) => createElement(ActionButton, { action: row.act, size: "sm" }) },
    ],
  }));
  assert.doesNotMatch(list, /Source|c-tracklist-head/);
  assert.match(list, /--c-tracks:auto;/);
  assert.equal((list.match(/data-action="world.invite"/g) ?? []).length, 2, "every row keeps its Action");
  assert.match(list, /^<div class="c-tracklist-box"><div [^>]*class="c-tracklist"/, "the box measures the list's own width");
});

test("TrackTitle: an icon sits whole before the words, which give way with an ellipsis", () => {
  const markup = html(createElement(TrackTitle, { title: "Telegram", icon: "send" }));
  assert.match(markup, /<span class="c-track-title c-track-title-icon"><svg[^>]*>.*<\/svg><span class="c-track-title-text">Telegram<\/span><\/span>/);
  const sheet = readFileSync(new URL("../src/skins/console/styles/tracklist.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-track-title-text \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
  assert.match(sheet, /@container c-tracklist \(max-width: 399px\)[^@]*\.c-track-optional,[^{]*\.c-tracklist-head-wide \{\s*display: none;/, "a narrow list drops its optional tracks");
});

test("ListColumn: its filter and the button beside it are one FieldAction row, the filter a SearchField (owner rule)", async () => {
  const { ListColumn } = await import("../src/skins/console/ui/ListColumn.tsx");
  const markup = html(createElement(ListColumn, { label: "Worlds", filter: { value: "", set: noop, placeholder: "Filter worlds" }, end: createElement("a", { className: "c-btn c-btn-default c-btn-sm c-btn-icon", href: "#/worlds" }, "T"), groups: [] }));
  assert.match(markup, /<div class="c-field-action" data-layout="field-action"><label class="c-filter-box c-search" data-field-box=""><svg[^>]*>.*?<\/svg><input aria-label="Filter worlds"[^>]*type="search"[^>]*><\/label><a class="c-btn/);
  assert.doesNotMatch(markup, /c-lcol-search|c-lcol-tools/, "no list-column filter of its own");
});

test("TrackList preview whole: an illustration's list shows whole rows only, never a more-row, with no cap and nothing for the gate to count", () => {
  type Line = Readonly<{ id: string }>;
  const rows: Line[] = Array.from({ length: 9 }, (_, index) => ({ id: `n${index}` }));
  const markup = html(createElement(TrackList<Line>, { label: "Example", rows, rowKey: (row) => row.id, preview: { whole: true }, header: false, tracks: [{ id: "t", header: "Title", width: "1fr", render: (row) => row.id }] }));
  assert.match(markup, /<div class="c-tracklist-box" data-preview="">/, "no data-cap or data-total: the gate's previewMore count does not apply");
  assert.doesNotMatch(markup, /c-tracklist-more/, "never a more-row");
  assert.equal(markup.match(/class="c-tracklist-row"/g)?.length, 9, "before it is measured, every row; once measured, the whole rows its box holds");
  assert.equal(previewSlots(400, 0, 44, 2, 9), 9, "no 6-slot cap: as many whole rows as the box holds");
  assert.equal(previewSlots(200, 0, 44, 2, 9), 4, "never a cut row");
});

test("Segmented: a refused option stays focusable, says why in its tooltip, cannot be chosen, and the arrow keys step over it (open item 3)", async () => {
  const { Segmented } = await import("../src/skins/console/ui/Segmented.tsx");
  const picked: string[] = [];
  const markup = html(createElement(Segmented<"a" | "b" | "c">, { label: "Hosting", value: "a", onChange: (value) => picked.push(value), options: [{ value: "a", label: "Persistent" }, { value: "b", label: "Fleet", disabled: true, hint: "Fleet hosting is off in this deployment" }, { value: "c", label: "Other" }] }));
  assert.match(markup, /<button aria-checked="false" aria-disabled="true" class="c-segment" data-tip="Fleet hosting is off in this deployment"/);
  assert.doesNotMatch(markup, /\sdisabled=""/, "focusable, so a keyboard reaches its reason");
});

test("Settings: one row a setting, its name then its control, on the shared tracks (open item 3)", async () => {
  const { Setting, Settings } = await import("../src/skins/console/ui/Setting.tsx");
  const markup = html(createElement(Settings, null, createElement(Setting, { label: "Hosting" }, "control")));
  assert.equal(markup, '<div class="c-settings"><div class="c-setting"><span class="c-setting-label">Hosting</span><span class="c-setting-control">control</span></div></div>');
});

test("ProgressBar: an operation's bar takes the busy colour; the first load's takes the accent", () => {
  const busy = renderToStaticMarkup(createElement(ProgressBar, { label: "Starting" }));
  assert.match(busy, /role="progressbar"/);
  assert.match(busy, /aria-label="Starting"/);
  assert.doesNotMatch(busy, /c-progress-accent/);
  const boot = renderToStaticMarkup(createElement(Boot, { model: { title: "Loading" } as never }));
  assert.match(boot, /class="c-progress c-progress-accent c-boot-step"/);
  const sheet = readFileSync(new URL("../src/skins/console/styles/skeleton.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-progress-accent \.c-progress-run \{\s*background: var\(--c-accent\);/);
});

test("one dialog for each kind of surface: a surface that replaces another swaps what it holds, so a drawer never closes and opens again (owner rule)", () => {
  let stack = raise([], "inbox");
  assert.equal(topOf(stack), "inbox");
  // One action closes the inbox and opens an alarm: the stack never empties, so the dialog stays open.
  stack = raise(lower(stack, "inbox"), "alarm");
  assert.deepEqual(stack, ["alarm"]);
  stack = raise(stack, "confirm");
  assert.equal(topOf(stack), "confirm", "a surface opened over another is drawn");
  stack = lower(stack, "confirm");
  assert.equal(topOf(stack), "alarm", "the one under it comes back");
  assert.equal(topOf(lower(stack, "alarm")), null, "the dialog closes with the last surface");
  const shell = readFileSync(new URL("../src/skins/console/Shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /<Layers>/, "the console's frame hosts every surface");
  const dialog = readFileSync(new URL("../src/skins/console/ui/Dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /createPortal\(parts_, host\.element\)/);
  assert.doesNotMatch(dialog, /setTimeout|performance\.now/, "no timer decides what a surface does");
});

test("a timer in the console measures time, never stands in for an event: motion ends on its own animation (owner rule)", async () => {
  const { readdirSync } = await import("node:fs");
  const root = new URL("../src/skins/console/", import.meta.url);
  const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(new URL(`${entry.name}/`, dir)) : /\.tsx?$/.test(entry.name) ? [new URL(entry.name, dir)] : []));
  // Each of these waits out a span a person reads by: a dwell, a clock, the front door's own loop.
  // The frame's two: the check a landed refresh shows dwells as Copy's does, and G waits its leader time for a letter.
  const allowed = new Set(["ui/Copy.tsx", "ui/Toast.tsx", "ui/Flashbar.tsx", "DoorExample.tsx", "ui/Frame.tsx", "Shell.tsx"]);
  const timed = files(root).filter((file) => /set(Timeout|Interval)\(/.test(readFileSync(file, "utf8"))).map((file) => file.pathname.slice(root.pathname.length));
  assert.deepEqual(timed.filter((file) => !allowed.has(file)), []);
  const hooks = readFileSync(new URL("../src/shell/hooks.ts", import.meta.url), "utf8");
  assert.doesNotMatch(hooks, /BOOT_(DELAY|MINIMUM)_MS|setTimeout/, "the boot card neither waits to appear nor holds the console back");
});

test("Hero: a working session keeps its game-tinted rule as it is; the work is said, not drawn over the rule", async () => {
  const { Hero } = await import("../src/skins/console/tabs/Hero.tsx");
  const game = { code: "mc", presentation: { tint: null, scene: null } };
  const glance = { live: true, players: 2, address: null, launchedAt: null, busy: false };
  const idle = html(createElement(Hero, { glance, label: "Restarting", game }));
  assert.match(idle, /class="c-card c-card-panel c-hero c-hero-tint-neutral c-hero-live"/);
  assert.doesNotMatch(idle, /role="status"|role="progressbar"/);
  const working = html(createElement(Hero, { glance: { ...glance, busy: true }, label: "Restarting", game }));
  assert.match(working, /class="c-card c-card-panel c-hero c-hero-tint-neutral c-hero-live"/);
  assert.match(working, /<span class="c-sr" role="status">Restarting<\/span>/);
  assert.doesNotMatch(working, /role="progressbar"/);
});

test("Hero: the banner always stands, with the game's mark as its picture and the world's day", async () => {
  const { Hero } = await import("../src/skins/console/tabs/Hero.tsx");
  const { dayNumber } = await import("../src/lib/format.ts");
  const day = 86_400_000;
  assert.equal(dayNumber("2026-01-01T00:00:00.000Z", Date.parse("2026-01-01T00:00:01.000Z")), 1, "the first day is day 1");
  assert.equal(dayNumber("2026-01-01T00:00:00.000Z", Date.parse("2026-01-01T00:00:00.000Z") + 41 * day), 42);
  assert.equal(dayNumber(null, 0), null);
  const mark = { viewBox: "0 0 512 512", d: "M0 0h512v512H0z" };
  const game = { code: "mc", presentation: { tint: "teal", scene: null, mark } };
  const since = new Date(Date.now() - 2 * day - 60_000).toISOString();
  // A world with no session: the banner stands with its day and the words for its address; no session figure.
  const off = html(createElement(Hero, { glance: { live: false, players: null, address: null, launchedAt: null, busy: false, life: { number: 2, since }, addressAbsent: "Assigned while online" }, label: "", game }));
  assert.match(off, /class="c-card c-card-panel c-hero c-hero-tint-teal"/);
  assert.match(off, /--c-hero-fill:0/, "the rule of a world that is off is only its track");
  assert.match(off, /<span aria-hidden="true" class="c-hero-mark" data-layer="glyph"><svg fill="currentColor" viewBox="0 0 512 512">/, "the mark is decoration, marked as laid under the facts on purpose");
  assert.match(off, /<dt>Wipe #2, day<\/dt><dd class="c-hero-big">.*?3.*?<\/dd>/);
  assert.match(off, /<dt>Address<\/dt><dd><span class="c-faint">Assigned while online<\/span><\/dd>/);
  assert.doesNotMatch(off, /Uptime|Players online/);
  assert.equal(off.match(/<dt>/g)?.length, 2);
  // A running world adds the session's two figures between the day and the address.
  const on = html(createElement(Hero, { glance: { live: true, players: 3, address: null, launchedAt: null, busy: false, life: { number: 2, since } }, label: "", game }));
  assert.deepEqual([...on.matchAll(/<dt>(.*?)<\/dt>/g)].map((found) => found[1]), ["Wipe #2, day", "Uptime", "Players online", "Address"]);
  assert.doesNotMatch(on, /--c-hero-fill/, "a running world's rule is full");
  // A world with no wipe says so in words, and a game with no mark draws no picture.
  const bare = html(createElement(Hero, { glance: { live: false, players: null, address: null, launchedAt: null, busy: false, life: null }, label: "", game: { code: "mc", presentation: { tint: null, scene: null } } }));
  assert.match(bare, /<dt>Wipe<\/dt><dd><span class="c-faint">No wipes yet<\/span><\/dd>/);
  assert.doesNotMatch(bare, /c-hero-mark/);
});

test("Badge: a frame count shows only above zero, is capped, and says how a change moves (A23)", async () => {
  const { Badge, badgeMotion, badgeText } = await import("../src/skins/console/ui/Badge.tsx");
  assert.equal(html(createElement(Badge, { count: 0 })), "");
  assert.equal(html(createElement(Badge, { count: 3, label: "3 requests" })), '<span aria-label="3 requests" class="c-badge" data-layer="glyph">3</span>');
  // On the bell the button says the count, so the badge is decoration.
  assert.equal(html(createElement(Badge, { count: 120, tone: "band" })), '<span aria-hidden="true" class="c-badge c-badge-band" data-layer="glyph">99+</span>');
  assert.equal(badgeText(99), "99");
  assert.equal(badgeMotion(3, 3), "none");
  assert.equal(badgeMotion(3, 4), "changed");
  assert.equal(badgeMotion(3, 2), "changed");
  assert.equal(badgeMotion(1, 0), "leaving");
  const frame = readFileSync(new URL("../src/skins/console/ui/Frame.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(frame, /className="c-badge"/, "the rail and the bell draw their count with Badge, not by hand");
});

test("Boot: the way in is drawn as steps; a done step is filled and the one in work is the travelling bar (A25)", async () => {
  const { bootSteps } = await import("../src/skins/console/Boot.tsx");
  assert.deepEqual(bootSteps({ title: "Loading" }), ["now"]);
  assert.deepEqual(bootSteps({ title: "Loading", step: 1, steps: 2 }), ["now", "next"]);
  assert.deepEqual(bootSteps({ title: "Loading", step: 2, steps: 2 }), ["done", "now"]);
  assert.deepEqual(bootSteps({ title: "Loading", step: 9, steps: 2 }), ["done", "now"]);
  const first = renderToStaticMarkup(createElement(Boot, { model: { title: "Checking", step: 1, steps: 2 } }));
  assert.match(first, /class="c-boot-card c-boot-first"/, "the mark is put together on the first step only");
  assert.equal(first.match(/role="progressbar"/g)?.length, 1);
  const second = renderToStaticMarkup(createElement(Boot, { model: { title: "Preparing", step: 2, steps: 2 } }));
  assert.match(second, /class="c-boot-card"/);
  assert.match(second, /<span aria-hidden="true" class="c-boot-step c-boot-step-done"><\/span><span aria-label="Preparing" class="c-progress c-progress-accent c-boot-step" role="progressbar">/);
});

test("Palette: a row shows why it matched, and a refresh says when it landed (A21)", async () => {
  const { hitRuns } = await import("../src/skins/console/ui/Palette.tsx");
  const { refreshLanded } = await import("../src/skins/console/ui/Frame.tsx");
  assert.deepEqual(hitRuns("Survival", ""), [{ text: "Survival", hit: false }]);
  assert.deepEqual(hitRuns("Stop Survival", "su"), [{ text: "Stop ", hit: false }, { text: "Su", hit: true }, { text: "rvival", hit: false }]);
  assert.deepEqual(hitRuns("Access", "acc ess"), [{ text: "Access", hit: true }]);
  assert.equal(refreshLanded({ busy: true, at: "a" }, false, "b"), true);
  assert.equal(refreshLanded({ busy: true, at: "a" }, false, "a"), false, "a refresh that failed read nothing new, so it shows no check");
  assert.equal(refreshLanded({ busy: false, at: "a" }, false, "b"), false, "a read nobody asked for shows no check");
  assert.equal(refreshLanded({ busy: true, at: "a" }, true, "b"), false);
});

test("Segmented: the chosen segment's fill is one thumb, and the segment keeps its own fill until the thumb is measured (A26)", () => {
  const seg = html(createElement(Segmented<"a" | "b">, { label: "Theme", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "a", onChange: noop }));
  assert.match(seg, /role="radiogroup"><span aria-hidden="true" class="c-segment-thumb" data-layer="glyph"><\/span><button aria-checked="true"/);
  assert.doesNotMatch(seg, /data-thumb/, "unmeasured, the track is not marked, so the chosen segment draws its fill");
  const sheet = readFileSync(new URL("../src/skins/console/styles/segmented.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-segmented:not\(\[data-thumb\]\) > \.c-segment\[aria-checked="true"\],\s*html\[data-skin="console"\] \.c-segmented\[data-thumb\] > \.c-segment-thumb \{/);
});

test("Changed: a value in words that stays does not move; it is drawn in its own box, not as a number (A8)", async () => {
  const { Changed } = await import("../src/skins/console/ui/Tick.tsx");
  assert.equal(html(createElement(Changed, { value: "1.2" }, "1.2")), '<span class="c-changed">1.2</span>');
});

test("ReleaseLine: releases by name, oldest first, with a tick for each world; the words say the same", async () => {
  const { ReleaseLine } = await import("../src/skins/console/ui/ReleaseLine.tsx");
  const { presetLine, releasesBehind, worldLine, RELEASE_LINE_STOPS } = await import("../src/core/release-line.ts");
  const worlds = [{ name: "Survival", release: "1.2" }, { name: "Creative", release: "1.2" }, { name: "Old", release: "0.9" }, { name: "New", release: null }];
  // Oldest first whatever the order given; a world on a release the preset does not list stands nowhere.
  assert.deepEqual(presetLine(["1.3", "1.1", "1.2", "1.2"], worlds), [
    { release: "1.1", worlds: [] },
    { release: "1.2", worlds: ["Survival", "Creative"] },
    { release: "1.3", worlds: [] },
  ]);
  // A long history keeps its newest releases and counts the rest; a long name leaves room for fewer.
  const many = presetLine(["1.0", "1.1", "1.2", "1.3", "1.4", "1.5", "1.10"], []);
  assert.deepEqual(many[0], { skipped: 7 - RELEASE_LINE_STOPS });
  assert.deepEqual(many.slice(1).map((stop) => "release" in stop && stop.release), ["1.3", "1.4", "1.5", "1.10"]);
  assert.deepEqual(presetLine(["39127124115.1", "45023300711.1"], []), [{ skipped: 1 }, { release: "45023300711.1", worlds: [] }]);
  assert.deepEqual(presetLine([], worlds), []);
  // A world's line starts where it stands and ends at the latest release.
  assert.deepEqual(worldLine(["1.1", "1.2", "1.3"], { name: "Survival", release: "1.2" }), [{ release: "1.2", worlds: ["Survival"] }, { release: "1.3", worlds: [] }]);
  assert.deepEqual(worldLine(["1.1", "1.2"], { name: "Survival", release: "1.2" }), [{ release: "1.2", worlds: ["Survival"] }]);
  assert.deepEqual(worldLine(["1.0", "1.1", "1.2", "1.3", "1.4", "1.5"], { name: "Survival", release: "1.0" }), [{ release: "1.0", worlds: ["Survival"] }, { skipped: 2 }, { release: "1.3", worlds: [] }, { release: "1.4", worlds: [] }, { release: "1.5", worlds: [] }]);
  assert.deepEqual(worldLine(["1.1"], { name: "Survival", release: "0.9" }), []);
  assert.equal(releasesBehind(["1.1", "1.2", "1.3"], "1.2"), 1);
  assert.equal(releasesBehind(["1.1", "1.2", "1.3"], "1.3"), 0);
  assert.equal(releasesBehind(["1.1"], "0.9"), null);
  assert.equal(releasesBehind(["1.1"], null), null);

  const line = html(createElement(ReleaseLine, { label: "3 releases · 1.2: Survival, Creative", stops: [{ skipped: 2 }, ...presetLine(["1.1", "1.2", "1.3"], worlds)] }));
  // One picture with its words as the name and the tooltip; a keyboard reaches the tooltip.
  const opening = line.slice(0, line.indexOf(">") + 1);
  for (const attribute of ['aria-label="3 releases · 1.2: Survival, Creative"', 'class="c-rline"', 'data-tip="3 releases · 1.2: Survival, Creative"', 'role="img"', 'tabindex="0"']) assert.ok(opening.includes(attribute), attribute);
  assert.match(line, /<span aria-hidden="true" class="c-rline-stop c-rline-skip">\+2<\/span>/);
  assert.match(line, /<span aria-hidden="true" class="c-rline-stop" data-release="1\.1">1\.1<\/span>/);
  assert.match(line, /<span aria-hidden="true" class="c-rline-stop c-rline-held" data-release="1\.2">1\.2<span class="c-rline-ticks"><i><\/i><i><\/i><\/span><\/span>/, "one tick a world");
  assert.match(line, /<span aria-hidden="true" class="c-rline-stop c-rline-latest" data-release="1\.3">1\.3<\/span><\/span>$/, "the line ends at the latest release");
  assert.equal(html(createElement(ReleaseLine, { label: "x", stops: [] })), "");
  const crowd = html(createElement(ReleaseLine, { label: "x", stops: [{ release: "1.0", worlds: ["a", "b", "c", "d", "e", "f", "g", "h"] }] }));
  assert.equal(crowd.match(/<i>/g)?.length, 6, "a crowded release draws six ticks; the words name every world");
  // Releases draws both of its lists with it, and no second column says the latest release.
  const releases = readFileSync(new URL("../src/skins/console/Releases.tsx", import.meta.url), "utf8");
  assert.match(releases, /<ReleaseLine label=\{\[t\("releases\.releaseCount"/);
  assert.match(releases, /stops=\{worldLine\(/);
  assert.doesNotMatch(releases, /id: "latest"/);
});

test("Avatar: a person wears one of six colours by name, the same every time; a request, a thing and a photo wear none", async () => {
  const { Avatar, hueOf, PERSON_HUES } = await import("../src/skins/console/ui/Avatar.tsx");
  assert.equal(PERSON_HUES, 6);
  for (const name of ["Demo owner", "Alex", "Taylor", "Casey", "Ёж", ""]) {
    assert.ok(hueOf(name) >= 1 && hueOf(name) <= PERSON_HUES, name);
    assert.equal(hueOf(name), hueOf(`  ${name.toUpperCase()} `), "case and outer spaces do not change the colour");
  }
  assert.ok(new Set(["Demo owner", "Alex", "Taylor", "Casey", "Sam", "Jordan", "Riley", "Morgan"].map(hueOf)).size >= 4, "a small group spreads over the colours");
  assert.match(html(createElement(Avatar, { name: "Alex" })), new RegExp(`class="c-avatar c-avatar-md" data-hue="${hueOf("Alex")}"`));
  assert.doesNotMatch(html(createElement(Avatar, { name: "Alex", tone: "request" })), /data-hue/, "someone who only asks is not one of the group yet");
  assert.doesNotMatch(html(createElement(Avatar, { name: "Some mod", tone: "quiet" })), /data-hue/);
  assert.doesNotMatch(html(createElement(Avatar, { name: "Alex", photoUrl: "https://example.test/a.png" })), /data-hue/);
  const sheet = readFileSync(new URL("../src/skins/console/styles/identity.css", import.meta.url), "utf8");
  for (let hue = 1; hue <= PERSON_HUES; hue += 1) assert.match(sheet, new RegExp(`\\.c-avatar\\[data-hue="${hue}"\\] \\{\\s+background: var\\(--c-person-${hue}\\);\\s+color: var\\(--c-person-ink\\);`), `hue ${hue} is drawn`);
});

test("DayStrip: days in order with today marked, a bar a thing in its owner's tint, a warning by its state's mark, and one count over the cap", async () => {
  const { DayStrip, DAY_CAP } = await import("../src/skins/console/ui/DayStrip.tsx");
  const mark = (id: string, extra: object = {}) => ({ id, tint: "teal" as const, kind: "ok" as const, tip: `Entry ${id}`, ...extra });
  const days = [
    { id: "d1", name: "Fri", label: "Friday 18 December: 0 notifications", today: false, marks: [] },
    { id: "d2", name: "Sat", label: "Saturday 19 December: 6 notifications", today: true, marks: [mark("a"), mark("b", { tint: "neutral" }), mark("c", { kind: "error" }), mark("d", { kind: "warning" }), mark("e", { tint: "rose" }), mark("f", { tint: "amber" })] },
  ];
  const strip = html(createElement(DayStrip, { days, label: "Last 7 days" }));
  assert.match(strip, /^<ol aria-label="Last 7 days" class="c-days" data-layout="days">/);
  assert.equal(strip.match(/<li /g)?.length, 2);
  assert.match(strip, /<li class="c-day"><span class="c-sr">Friday 18 December: 0 notifications<\/span><span aria-hidden="true" class="c-day-marks"><\/span><span aria-hidden="true" class="c-day-name">Fri<\/span><\/li>/, "a quiet day keeps its column and its name");
  assert.match(strip, /<li aria-current="date" class="c-day">/, "today is said, not only drawn");
  assert.equal(strip.match(/class="c-day-mark /g)?.length, DAY_CAP, "no more bars than the cap");
  assert.match(strip, /<span class="c-day-more">\+2<\/span>/, "the rest are one count");
  assert.doesNotMatch(strip, /Entry a|Entry b/, "the oldest give way");
  assert.match(strip, /class="c-day-mark c-day-mark-flag c-tone-err" data-tip="Entry c"><span aria-hidden="true" class="c-mark c-mark-gem">/, "an error is its state's mark, never colour alone");
  assert.match(strip, /class="c-day-mark c-day-mark-flag c-tone-warn" data-tip="Entry d"><span aria-hidden="true" class="c-mark c-mark-triangle">/);
  assert.match(strip, /class="c-day-mark c-day-mark-rose" data-tip="Entry e"/);
  assert.match(strip, /class="c-day-mark c-day-mark-amber" data-tip="Entry f"/);
  const loading = html(createElement(DayStrip, { days, label: "Last 7 days", loading: true }));
  assert.match(loading, /aria-busy="true"/);
  assert.equal(loading.match(/<li /g)?.length, 2, "the days stand while their entries load, so the strip keeps its height");
  assert.equal(loading.match(/c-skeleton/g)?.length, 2);
  assert.doesNotMatch(loading, /c-day-mark |notifications/);
});

test("Empty: the frame around its icon is drawn in CSS alone, breathes only as ambient motion, and is still on a failure and a skeleton (A32)", () => {
  const sheet = readFileSync(new URL("../src/skins/console/styles/empty.css", import.meta.url), "utf8");
  assert.match(sheet, /\.c-empty-icon::before \{[^}]*animation: c-breath var\(--c-loop-breath\) var\(--c-ease\) infinite alternate;/);
  assert.match(sheet, /\[data-ambient="off"\] \.c-empty-icon::before,\s*html\[data-skin="console"\] \.c-empty-icon:has\(> \.c-skeleton\)::before \{\s*animation: none;/);
  assert.match(sheet, /\.c-empty-error \.c-empty-icon::before \{[^}]*animation: none;/);
  assert.equal(html(createElement(Empty, { icon: "bedtime", title: "Nothing online", size: "sm" })).match(/<span|<strong/g)?.length, 2, "the markup gains nothing: an icon box and a title");
});

test("the assistant with no conversation open says so in the thread's place, centred, instead of a blank pane", async () => {
  const { AssistantPanel } = await import("../src/skins/console/AssistantPanel.tsx");
  const act = (id: string, label: string) => action(id, label, () => undefined);
  const panel = html(createElement(AssistantPanel, { model: { open: act("assistant.show", "Assistant"), close: act("assistant.hide", "Close"), shown: true, conversations: { status: "ready", value: [] }, startNew: act("assistant.new", "New conversation"), thread: null, draft: "", setDraft: () => undefined, model: "haiku", setModel: () => undefined, choices: [], send: act("assistant.send", "Send") } as never }));
  assert.match(panel, /<div class="c-assistant-entries"><div class="c-empty" data-layout="centred">.*?<strong class="c-empty-title">New conversation<\/strong><\/div><\/div>/);
});

test("Choice tiles: a radio group of drawings, one tab stop, a refused option dashed with its reason, arrows that step over it", () => {
  const options = [
    { value: "a", label: "Iris", palette: "iris" },
    { value: "b", label: "Autumn", palette: "autumn", disabled: true, hint: "Not in this plan." },
    { value: "c", label: "Both", palette: "winter", theme: "system" as const, action: "look.c" },
  ];
  const markup = renderToStaticMarkup(createElement(TileChoice, { name: "paint", label: "Paint", options, value: "a", onChange: () => {}, tiles: true }));
  assert.match(markup, /^<div aria-label="Paint" class="c-choice-tiles" data-choice="paint" role="radiogroup">/);
  assert.equal(markup.match(/role="radio"/g)?.length, 3);
  assert.match(markup, /aria-checked="true" class="c-choice-tile" data-value="a" role="radio" tabindex="0" type="button"/);
  assert.match(markup, /aria-checked="false" aria-disabled="true" class="c-choice-tile" data-tip="Not in this plan\." data-value="b" role="radio" tabindex="-1"/, "a refused tile stays in the group and says why");
  assert.match(markup, /data-action="look\.c" data-value="c"/, "a tile carries its Action");
  assert.match(markup, /<span aria-hidden="true" class="c-choice-tile-view"><span class="c-choice-mini c-choice-preview" data-palette="winter" data-theme="light">.*?<span class="c-choice-mini c-choice-preview" data-palette="winter" data-theme="dark">/s, "System is drawn as light and dark side by side");
  assert.equal(markup.match(/c-choice-tile-check/g)?.length, 1, "only the chosen tile shows the check");
  assert.equal(tileStep(options, "a", 1), "c", "an arrow steps over a refused option");
  assert.equal(tileStep(options, "a", -1), "c");
  assert.equal(tileStep(options, "c", 1), "a", "round the ends");
  assert.equal(tileStep([options[0]!], "a", 1), null);
  const choice = readFileSync(new URL("../src/skins/console/styles/choice.css", import.meta.url), "utf8");
  assert.match(choice, /\.c-choice-mini \{[^}]*background: var\(--c-preview-ground\);/, "a drawing's colours come from tokens.css");
  assert.match(choice, /\.c-choice-tile\[aria-checked="true"\] \{[^}]*border-color: var\(--c-accent\);/);
});

test("Setting wide and Settings fill: the name over a control that takes the row; a whole Grow never cuts its content", () => {
  const markup = renderToStaticMarkup(createElement(FillSettings, { fill: true }, createElement(WideSetting, { label: "Theme", wide: true }, "tiles")));
  assert.equal(markup, '<div class="c-settings c-settings-fill"><div class="c-setting c-setting-wide"><span class="c-setting-label">Theme</span><span class="c-setting-control">tiles</span></div></div>');
  assert.equal(renderToStaticMarkup(createElement(WholeGrow, { whole: true }, "x")), '<div class="c-grow" data-layout="grow" data-whole="true">x</div>');
  const page = readFileSync(new URL("../src/skins/console/styles/page.css", import.meta.url), "utf8");
  assert.match(page, /\.c-grow\[data-whole\] > \.c-card > \.c-card-body \{\s*flex: 1 0 auto;\s*overflow: visible;/, "its card shows its content whole; a short screen scrolls the page");
});

test("LifeLine: a wipe a bar by its days in the game's tint, a stem a backup, today at the end, one wipe kept strong, and the picture said in words", async () => {
  const { LifeLine } = await import("../src/skins/console/ui/LifeLine.tsx");
  const { lifeLine, lifeWords } = await import("../src/core/life-line.ts");
  const { TINTS } = await import("../src/skins/console/ui/GameGlyph.tsx");
  const now = Date.parse("2026-12-21T12:00:00.000Z");
  const wipes = [
    { id: "gen-1", number: 1, state: "closed" as const, createdAt: "2026-04-01T12:00:00.000Z", closedAt: "2026-08-20T12:00:00.000Z", originRelease: "1.1" },
    { id: "gen-2", number: 2, state: "current" as const, createdAt: "2026-08-20T12:00:00.000Z", closedAt: null, originRelease: "1.2" },
  ];
  const life = lifeLine(wipes, [{ key: "k", archiveName: "k", checksum: "k", generationId: "gen-2", sizeBytes: 1024 * 1024, storedAt: "2026-10-20T12:00:00.000Z", release: null, releaseSource: null }], now);
  const line = html(createElement(LifeLine, { id: "test-world", life, label: lifeWords(life, now), tint: "teal", chosen: "gen-2" }));
  assert.match(line, /^<div aria-label="2 wipes · 265 days · 1 backup" class="c-life c-life-tint-teal c-life-reveal" data-layout="life" role="img"><ol aria-hidden="true" class="c-life-spans">/, "one picture with its words; the bars are hidden from assistive technology");
  assert.match(line, /<li class="c-life-span c-life-quiet" data-wipe="1" style="flex-grow:142"><span class="c-life-name"><b>#1<\/b><span>142 days<\/span><\/span><span class="c-life-marks"><\/span><span class="c-life-bar" data-tip="Wipe #1 · [^"]+ – [^"]+ · 142 days · Release 1\.1">/, "a wipe that is not the chosen one is quiet; its bar says the wipe in a tooltip");
  assert.match(line, /<li class="c-life-span c-life-current" data-wipe="2" style="flex-grow:124"><span class="c-life-name"><b>#2<\/b><span>day 124<\/span><\/span><span class="c-life-marks"><i style="--c-life-at:[\d.]+;--c-life-weight:1" data-tip="[^"]+ · 1\.0 MiB"><\/i><\/span><span class="c-life-bar" data-tip="Wipe #2 · [^"]+ – Today · 124 days · Release 1\.2">/, "the current wipe counts its day as the banner does, and holds its backup as a stem");
  assert.match(line, /<div aria-hidden="true" class="c-life-axis"><span>[^<]+<\/span><span>Today<\/span><\/div><\/div>$/);
  assert.doesNotMatch(line, /tabindex|<button|<a /, "nothing on the line is a control or a tab stop");
  assert.doesNotMatch(html(createElement(LifeLine, { id: "test-world", life, label: "x", tint: "neutral" })), /c-life-quiet/, "with no wipe chosen every bar is strong");
  assert.equal(html(createElement(LifeLine, { id: "none", life: lifeLine([], [], now), label: "x", tint: "neutral" })), "", "a world with no wipe draws no line");
  const many = Array.from({ length: 8 }, (_, index) => ({ id: `g${index}`, number: index + 1, state: index === 7 ? "current" as const : "closed" as const, createdAt: new Date(now - (9 - index) * 86_400_000).toISOString(), closedAt: index === 7 ? null : new Date(now - (8 - index) * 86_400_000).toISOString(), originRelease: "1" }));
  assert.match(html(createElement(LifeLine, { id: "many", life: lifeLine(many, [], now), label: "x", tint: "amber" })), /<li class="c-life-skip">\+2<\/li><li class="c-life-span" data-wipe="3"/, "older wipes are one count before the line");
  const sheet = readFileSync(new URL("../src/skins/console/styles/life.css", import.meta.url), "utf8");
  for (const tint of TINTS) assert.match(sheet, new RegExp(`\\.c-life-tint-${tint} \\{\\s+--c-life-tint: var\\(--c-tint-${tint}\\);`), `the ${tint} tint is drawn`);
});
