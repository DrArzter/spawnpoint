import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { rootHomeShows } from "../src/core/Console.tsx";
import type { RootHomeModel } from "../src/core/models.ts";
import { consoleSkin } from "../src/skins/console/index.ts";
import { Meter } from "../src/skins/console/ui/Meter.tsx";
import { aGame } from "./support/fixtures.ts";

// Step 6: the root Home's cards, each by its own permission, and the Meter contract.

test("root Home: each card shows by its own permission, never by another card's", () => {
  assert.deepEqual(rootHomeShows(new Set()), { running: false, games: false, attention: false, hosts: false, thisMonth: false, notifications: true });
  assert.deepEqual(rootHomeShows(new Set(["access.manage"])), { running: false, games: false, attention: true, hosts: false, thisMonth: false, notifications: true }, "the access row without status.read");
  assert.deepEqual(rootHomeShows(new Set(["release.read"])), { running: false, games: false, attention: true, hosts: false, thisMonth: false, notifications: true }, "Needs attention with release.read (plan step 6)");
  assert.deepEqual(rootHomeShows(new Set(["status.read", "metrics.read"])), { running: true, games: true, attention: false, hosts: true, thisMonth: false, notifications: true });
});

test("root Home: This month shows with cost.read alone, and no other permission, Owner's included, stands in for it", () => {
  assert.equal(rootHomeShows(new Set(["cost.read"])).thisMonth, true);
  assert.deepEqual(rootHomeShows(new Set(["cost.read"])), { running: false, games: false, attention: false, hosts: false, thisMonth: true, notifications: true });
  for (const other of ["status.read", "metrics.read", "access.manage", "release.read", "host.manage"]) assert.equal(rootHomeShows(new Set([other])).thisMonth, false, other);
});

test("root Home: a person with access.manage alone still sees Needs attention", () => {
  const model: RootHomeModel = {
    status: "ready", running: null, games: null, hosts: null, hostCount: 0,
    attention: { status: "ready", value: [] },
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.match(markup, /Needs attention/);
  assert.doesNotMatch(markup, /Running now/);
  assert.doesNotMatch(markup, /Worlds by game/);
});

test("root Home: Needs attention and Notifications take the free height, with or without hosts (no empty page end)", () => {
  const model: RootHomeModel = {
    status: "ready", running: [], games: [], hostCount: 1,
    hosts: { status: "ready", value: [{ id: "shared", name: "Shared game host", worlds: 1, shape: null, cpu: { value: null, peak: null }, memory: { value: null, peak: null }, metrics: null, href: "#/worlds/g/w/metrics", world: { world: { id: "w" }, game: aGame({ id: "g" }), status: { kind: "ok", label: "Online" } } } as never] },
    attention: null,
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.match(markup, /<div class="c-grow" data-layout="grow"><div class="c-grid c-grid-band" data-layout="grid">(?:(?!c-grid-band).)*Notifications/s, "the lists band is the Grow (Cosmo 3)");
  assert.doesNotMatch(markup, /<div class="c-grow" data-layout="grow"><div class="c-grid c-grid-band" data-layout="grid">(?:(?!c-grid-band).)*Worlds by game/s);
  assert.equal(markup.match(/data-layout="grow"/g)?.length, 1, "one Grow");
});

test("root Home: no running host, no Hosts band, so Nothing online is said once (Cosmo 2)", () => {
  const model: RootHomeModel = {
    status: "ready", running: [], games: [], hostCount: 0, hosts: { status: "ready", value: [] },
    attention: null,
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.doesNotMatch(markup, />Hosts</);
  assert.equal(markup.match(/Nothing online/g)?.length, 1);
});

test("Meter: role meter with its values and a spoken label; the value in mono at one width; warn from 85%", () => {
  const calm = renderToStaticMarkup(createElement(Meter, { label: "CPU", value: 42.4, peak: 71 }));
  assert.match(calm, /aria-label="CPU" aria-valuemax="100" aria-valuemin="0" aria-valuenow="42" aria-valuetext="42%" class="c-meter" role="meter" data-tip="6-hour peak: 71%" tabindex="0"/);
  assert.match(calm, /c-meter-fill" style="width:42%"/);
  assert.doesNotMatch(calm, /c-mark/);
  const hot = renderToStaticMarkup(createElement(Meter, { label: "Memory", value: 91 }));
  assert.match(hot, /class="c-meter c-meter-warn"/);
  assert.match(hot, /c-mark c-mark-triangle/);
  assert.match(renderToStaticMarkup(createElement(Meter, { label: "CPU", value: null })), /aria-valuetext="Unknown"/);
});

test("root Home: Hosts gives one row per host, so two worlds on the shared host share one row and one reading", async () => {
  const { hostRows } = await import("../src/core/Console.tsx");
  const row = (id: string, placement: "fleet" | "configured") => ({ world: { id, displayName: id, placement }, game: { id: "minecraft" } }) as never;
  const meters = new Map([["survival", { cpu: { value: 40, peak: 60 }, memory: { value: 50, peak: 55 } }]]);
  const rows = hostRows([row("survival", "configured"), row("vanilla", "configured"), row("spare", "fleet")], meters, { id: "host-game", name: "Shared game host", state: "running", provenance: "configured", instanceType: "m7i-flex.large" }, true);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((host) => [host.name, host.worlds, host.shape]), [["Shared game host", 2, "m7i-flex.large"], ["spare", 1, null]]);
  assert.equal(rows[0]!.cpu.value, 40, "one reading for the shared host");
  assert.equal(rows[0]!.metrics, null, "no series without a reading");
});

test("Meter trend: a 6-hour sparkline over the track, broken at a gap, and the current value beside it (open item 1)", async () => {
  const { sparkPath } = await import("../src/skins/console/ui/Meter.tsx");
  assert.equal(sparkPath([10, 20, null, 30, 40]), "M0 90L1 80M3 70L4 60", "a gap breaks the line");
  assert.equal(sparkPath([null, 50, null]), "", "one lone reading draws nothing");
  const markup = renderToStaticMarkup(createElement(Meter, { label: "CPU", value: 42, peak: 71, trend: [10, 20, 42] }));
  assert.match(markup, /class="c-meter c-meter-trend"/);
  assert.match(markup, /<svg aria-hidden="true" class="c-meter-track c-meter-spark" preserveAspectRatio="none" viewBox="0 0 2 100"><path class="c-meter-line" d="M0 90L1 80L2 58"/);
  assert.match(markup, /aria-valuetext="42%"/);
  assert.doesNotMatch(markup, /c-meter-fill/, "no bar beside the line");
});

test("root Home: Hosts is a preview, one row a running host that opens its own view, with CPU and memory sparklines; no large charts (open item 1)", () => {
  const points = [{ at: "2026-12-04T06:00:00.000Z", value: 20 }, { at: "2026-12-04T06:05:00.000Z", value: 30 }];
  const metrics = { range: "6h", startedAt: "", endedAt: "", periodSeconds: 300, series: [
    { id: "cpu", label: "CPU", unit: "percent", points },
    { id: "memory", label: "Memory", unit: "percent", points },
  ] };
  const host = (id: string, name: string) => ({ id, name, href: `#/worlds/minecraft/${id}/metrics`, worlds: 1, shape: null, cpu: { value: 30, peak: 30 }, memory: { value: 30, peak: 30 }, metrics, world: { world: { id, placement: "fleet" }, game: aGame({ id: "minecraft", displayName: "Minecraft" }), status: { kind: "ok", label: "Online" } } }) as never;
  const model: RootHomeModel = {
    status: "ready", running: [], games: [], hostCount: 2,
    hosts: { status: "ready", value: [host("survival", "Shared game host"), host("hardcore", "Hardcore host")] },
    attention: null,
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  const card = markup.slice(markup.indexOf('aria-label="Hosts"'));
  assert.match(card, /href="#\/worlds\/minecraft\/hardcore\/metrics"/, "a row opens its host's view");
  assert.equal(card.match(/c-meter c-meter-trend/g)?.length, 4, "CPU and memory sparklines a host");
  assert.match(markup, /data-preview=""[^>]*><div aria-label="Hosts"/, "Hosts is a preview");
  assert.doesNotMatch(markup, /c-grid-metrics|class="c-chart"/, "the large charts are gone from Home");
});

test("host trend: one meter variant a column, and a host's line only from its current session (review items 3 and 4)", async () => {
  const { trendOf } = await import("../src/skins/console/RootHome.tsx");
  const { sparkPath } = await import("../src/skins/console/ui/Meter.tsx");
  const quiet = { metrics: null, world: { launchedAt: null } } as never;
  assert.deepEqual(trendOf(quiet, "cpu"), [], "no metrics, an empty trend, not the bar");
  const markup = renderToStaticMarkup(createElement(Meter, { label: "CPU", value: null, trend: trendOf(quiet, "cpu") }));
  assert.match(markup, /class="c-meter c-meter-trend"/);
  assert.doesNotMatch(markup, /c-meter-fill|<path/);
  assert.match(markup, /c-meter-value">—</);

  // Every running host the demo serves draws at least two joined points, none before its session became ready.
  const store = await import("../src/demo/store.ts");
  const snapshot = store.snapshot();
  const running = snapshot.games.flatMap((game) => game.worlds.flatMap((world) => {
    const session = world.placement === "fleet" ? world.session : game.lifecycle?.activeWorldId === world.id ? game.lifecycle : null;
    return session?.observedState === "ready" && session.readyAtEpochSeconds ? [{ game: game.id, world: world.id, since: new Date(session.readyAtEpochSeconds * 1000).toISOString() }] : [];
  }));
  assert.equal(running.length, 4, "the demo runs four hosts");
  for (const host of running) {
    const metrics = store.worldMetrics(host.game, host.world, "6h");
    const row = { metrics, world: { launchedAt: host.since } } as never;
    for (const id of ["cpu", "memory"] as const) {
      const trend = trendOf(row, id);
      assert.ok((sparkPath(trend).match(/L/g)?.length ?? 0) >= 1, `${host.world} ${id} draws a line`);
      const points = metrics!.series.find((series) => series.id === id)!.points;
      trend.forEach((value, index) => { if (value !== null) assert.ok(Date.parse(points[index]!.at) >= Date.parse(host.since), `${host.world} ${id} starts with its session`); });
      const first = trend.findIndex((value) => value !== null);
      assert.ok(Date.parse(points[first]!.at) <= Date.parse(host.since) + 15 * 60_000, `${host.world} ${id}: the demo's session starts at its uptime`);
    }
  }
});

test("compact ByState: one row, the bar then each count beside its own state's mark, the word in its tooltip (owner note)", async () => {
  const { ByState } = await import("../src/skins/console/Home.tsx");
  const row = (kind: string, label: string) => ({ world: { id: label }, status: { kind, label } }) as never;
  const markup = renderToStaticMarkup(createElement(ByState, { compact: true, rows: [row("ok", "Online"), row("ready", "Ready"), row("ready", "Ready")] }));
  assert.match(markup, /^<span class="c-bystate c-bystate-compact"><span class="c-bystate-bar">/, "the bar carries no one tooltip for all its states");
  // Each segment its own tooltip, anchored over it, and its own spoken text (owner rule).
  assert.match(markup, /<span aria-label="Online 1" class="c-bystate-seg c-bystate-ok" role="img" style="flex-grow:1" data-tip="Online 1" tabindex="0"><\/span>/);
  assert.match(markup, /<span aria-label="Ready 2" class="c-bystate-seg c-bystate-ready" role="img" style="flex-grow:2" data-tip="Ready 2" tabindex="0"><\/span>/);
  assert.match(markup, /<span aria-label="1 Online" class="c-bystate-count c-tone-ok" role="img" data-tip="Online" tabindex="0"><span aria-hidden="true" class="c-mark c-mark-fill"><\/span><b>1<\/b><\/span>/);
  assert.match(markup, /aria-label="2 Ready"[^>]*>.*c-mark-hollow/);
});

test("Worlds by game: the state names said once, as the bar column's key in its header; the total has its own header (Cosmo 4)", async () => {
  const row = (kind: string, label: string) => ({ world: { id: `${label}${kind}` }, status: { kind, label } }) as never;
  const model: RootHomeModel = {
    status: "ready", running: [], hostCount: 0, hosts: null, attention: null,
    games: [{ game: aGame({ id: "minecraft", displayName: "Minecraft" }), href: "#/home/minecraft", list: "#/worlds/minecraft", rows: [row("ok", "Online"), row("ready", "Ready")] }],
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  const head = markup.match(/aria-label="Worlds by game"[^>]*><div class="c-tracklist-head"[^>]*>(.*?)<\/div><div class="c-tracklist-row"/s)?.[1] ?? "";
  assert.match(head, /<span class="c-sr">State<\/span><span aria-hidden="true" class="c-bystate-key">/, "the key, with the column's spoken name");
  assert.match(head, /c-mark-fill"><\/span>Online<\/span>/);
  assert.match(head, /role="columnheader">Worlds<\/span>$/, "the total column says Worlds");
  const body = markup.slice(markup.indexOf("Worlds by game"));
  assert.equal(body.match(/>Online</g)?.length, 1, "each name once, in the key");
});

test("root Home: a row that leads somewhere is its link across the row; its buttons keep their own action (owner rule)", () => {
  const retry = { id: "release.build", label: "Retry build", run: () => undefined };
  const model: RootHomeModel = {
    status: "ready", running: [], hostCount: 0, hosts: null,
    games: [{ game: aGame({ id: "minecraft", displayName: "Minecraft" }), href: "#/home/minecraft", list: "#/worlds/minecraft", rows: [] }],
    attention: { status: "ready", value: [
      { id: "build:minecraft:skyblock", status: { kind: "error", label: "Build failed" }, subject: "Skyblock", game: aGame({ id: "minecraft", displayName: "Minecraft" }), reason: "Build of 1.0 failed", href: "#/releases/minecraft", action: retry },
      { id: "access", status: { kind: "pending", label: "Access requests" }, subject: "1 access request", game: null, reason: "Newest from Jordan", href: "#/access/users/requests/telegram%3A42", action: null },
    ] },
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.match(markup, /<a class="c-track-title" href="#\/home\/minecraft"><span class="c-game-name">/, "the game's row opens its home, the name a real link");
  assert.match(markup, /<a class="c-track-title" href="#\/access\/users\/requests\/telegram%3A42"><span class="c-game-name c-world-name"><span aria-label="Access requests" class="c-world-name-mark" role="img" data-tip="Access requests">/, "the access row opens Access at the newest request, its own mark in the game mark's box");
  assert.match(markup, /c-game-name-text" data-cut="1 access request">1 access request<\/span>/);
  assert.match(markup, /<a class="c-track-title" href="#\/releases\/minecraft"><span class="c-game-name c-world-name"><span aria-label="Minecraft" class="c-world-name-mark" role="img" data-tip="Minecraft">/, "a failed build's row opens Releases, its game's mark before the name (owner rule)");
  assert.match(markup, /data-cut="Skyblock">Skyblock<\/span><\/span><\/a>/);
  const attention = markup.slice(markup.indexOf('aria-label="Needs attention"'));
  assert.doesNotMatch(attention.slice(0, attention.indexOf("Notifications")), /c-mark|c-indicator/, "no leading state mark: the reason says it in words (owner rule)");
  assert.match(attention, /<span class="c-track-words c-tone-err">Build of 1.0 failed<\/span>/, "the reason in its state's tone");
  assert.match(markup, /data-action="release.build"/, "Retry keeps its own action");
});

test("WorldName: the game's mark before the name, the game's name only in the mark's tooltip and spoken text; words toned only where they warn (owner rule)", async () => {
  const { WorldName } = await import("../src/skins/console/ui/GameGlyph.tsx");
  const { wordTone } = await import("../src/skins/console/ui/Status.tsx");
  const markup = renderToStaticMarkup(createElement(WorldName, { game: aGame({ id: "minecraft", displayName: "Minecraft" }), name: "Survival" }));
  assert.match(markup, /^<span class="c-game-name c-world-name"><span aria-label="Minecraft" class="c-world-name-mark" role="img" data-tip="Minecraft"><span aria-hidden="true" class="c-glyph c-glyph-sm/);
  assert.match(markup, /<span class="c-game-name-text" data-cut="Survival">Survival<\/span><\/span>$/, "one line, its full text the tooltip");
  assert.equal(markup.match(/Minecraft/g)?.length, 2, "the game's name is never written, only said");
  assert.deepEqual(["ok", "info", "pending", "warning", "error"].map((kind) => wordTone(kind as never)), [undefined, undefined, undefined, "c-tone-warn", "c-tone-err"]);
});

test("root Home: Running now and Hosts name each world by WorldName and carry no Game column (owner rule)", () => {
  const game = aGame({ id: "minecraft", displayName: "Minecraft" });
  const world = { world: { id: "survival", displayName: "Survival", placement: "configured" }, game, href: "#/worlds/minecraft/survival", status: { kind: "ok", label: "Online" }, players: 3, launchedAt: null, address: null } as never;
  const model: RootHomeModel = {
    status: "ready", running: [world], games: [], hostCount: 1, attention: null,
    hosts: { status: "ready", value: [{ id: "shared", name: "Shared game host", href: "#/worlds/minecraft/survival/metrics", worlds: 1, shape: null, cpu: { value: 10, peak: 10 }, memory: { value: 10, peak: 10 }, metrics: null, world } as never] },
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  for (const card of ["Running now", "Hosts"]) {
    const start = markup.indexOf(`aria-label="${card}"`);
    assert.doesNotMatch(markup.slice(start, markup.indexOf("</section>", start)), /role="columnheader">Game</, `${card}: no Game column where the mark says it`);
  }
  assert.match(markup, /c-world-name-mark" role="img" data-tip="Minecraft">.*?Survival/s);
  assert.match(markup, /c-world-name-mark" role="img" data-tip="Minecraft">.*?Shared game host/s);
});

test("root Home: a world in a list across games is one line, nothing under its name; the shared host takes the host icon; every notification has one mark and its time in its own track (owner rule)", async () => {
  const { inboxTracks } = await import("../src/skins/console/InboxPanel.tsx");
  const game = aGame({ id: "minecraft", displayName: "Minecraft" });
  const world = { world: { id: "survival", displayName: "Survival", placement: "configured" }, game, href: "#/worlds/minecraft/survival", status: { kind: "ok", label: "Online" }, players: 3, launchedAt: null, address: null } as never;
  const host = (id: string, shared: boolean, shape: string | null) => ({ id, shared, name: shared ? "Shared game host" : "Hardcore host", href: "#/x", worlds: 1, shape, cpu: { value: 1, peak: 1 }, memory: { value: 1, peak: 1 }, metrics: null, world }) as never;
  const note = (id: string, topic: string, withGame: boolean) => ({ id, text: `${id} text`, status: { kind: "ok", label: "Done" }, game: withGame ? game : null, topic, at: "2026-12-05T10:00:00.000Z", open: null });
  const model: RootHomeModel = {
    status: "ready", running: [world], games: [], hostCount: 2, attention: null,
    hosts: { status: "ready", value: [host("shared", true, "m7i-flex.large"), host("fleet:hardcore", false, null)] },
    notifications: { status: "ready", value: [note("a", "worlds.started", true), note("b", "releases.promoted", false), note("c", "costs.budget", false)] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  for (const card of ["Running now", "Hosts", "Notifications"]) {
    const start = markup.indexOf(`aria-label="${card}"`);
    const body = markup.slice(start, markup.indexOf("</section>", start));
    assert.doesNotMatch(body, /class="c-track-line"/, `${card}: no line under a name`);
  }
  assert.match(markup, /aria-label="Shared host" class="c-world-name-mark" role="img" data-tip="Shared host">/, "the shared host belongs to no game");
  assert.match(markup, /role="columnheader">Instance type</, "the shape in its own column, with access.manage");
  const inbox = markup.slice(markup.indexOf('aria-label="Notifications"'));
  const rows = inbox.split('class="c-tracklist-row"').slice(1, 4);
  for (const row of rows) assert.equal(row.match(/c-world-name-mark/g)?.length, 1, "one mark a notification, a game's or its topic's");
  assert.match(inbox, /aria-label="Releases" class="c-world-name-mark"/);
  assert.match(inbox, /aria-label="Costs" class="c-world-name-mark"/);
  assert.deepEqual(inboxTracks.map((track) => track.id), ["notification", "at"], "the time is a track of its own");
});

test("a page dialog belongs to its page: the page key changes with the page, the game, the world, its tab or the view (open item 3)", async () => {
  const { pageKey } = await import("../src/core/useConsole.ts");
  const base = { page: "worlds", gameId: "minecraft", worldId: null, worldTab: "details", worldsView: "list", accessTab: "users" };
  const key = pageKey(base);
  assert.equal(pageKey({ ...base }), key, "the same page keeps its dialogs");
  for (const change of [{ page: "releases" }, { gameId: "factorio" }, { worldId: "survival" }, { worldTab: "backups" }, { worldsView: "overview" }, { accessTab: "roles" }]) {
    assert.notEqual(pageKey({ ...base, ...change }), key, `${JSON.stringify(change)} leaves the page`);
  }
  const source = (await import("node:fs")).readFileSync(new URL("../src/core/useConsole.ts", import.meta.url), "utf8");
  for (const close of ["setConfirmation(null)", "setInvite(null)", "setCreating(null)", "setEditing(null)", "setEditingGameSettings(null)"]) {
    const effect = source.slice(source.indexOf("const shownPage = pageKey(route)"), source.indexOf("}, [shownPage]);"));
    assert.ok(effect.includes(close), `${close} on a page change`);
  }
});

test("the week: seven local days, today last, each entry in the day it arrived, oldest first; older and later entries stay out", async () => {
  const { weekOf } = await import("../src/core/week.ts");
  const now = new Date(2026, 11, 19, 21, 30).getTime();
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const row = (id: string, when: string) => ({ id, text: id, status: { kind: "ok" as const, label: "Done" }, game: null, topic: "worlds.started", at: when, open: null });
  const week = weekOf([row("late", at(19, 20)), row("early", at(19, 0)), row("first", at(13, 0)), row("old", at(12, 23)), row("tomorrow", at(20, 1)), row("bad", "never")], now);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((day) => new Date(day.start).getDate()), [13, 14, 15, 16, 17, 18, 19]);
  assert.deepEqual(week.map((day) => day.today), [false, false, false, false, false, false, true]);
  assert.deepEqual(week.map((day) => day.rows.map((entry) => entry.id)), [["first"], [], [], [], [], [], ["early", "late"]]);
});

test("root Home: Last 7 days is a band of its own from the inbox, its count the week's entries; it keeps its days while loading and leaves with the inbox's failure", async () => {
  const { LastDays } = await import("../src/skins/console/RootHome.tsx");
  const now = new Date(2026, 11, 19, 21, 30).getTime();
  const game = aGame();
  const rows = [
    { id: "n1", text: "Survival is up.", status: { kind: "ok" as const, label: "Done" }, game, topic: "worlds.started", at: new Date(2026, 11, 19, 20).toISOString(), open: null },
    { id: "n2", text: "Budget alert", status: { kind: "error" as const, label: "Needs attention" }, game: null, topic: "costs.budget", at: new Date(2026, 11, 17, 9).toISOString(), open: null },
    { id: "n3", text: "Long ago", status: { kind: "ok" as const, label: "Done" }, game, topic: "worlds.started", at: new Date(2026, 11, 1, 9).toISOString(), open: null },
  ];
  const card = renderToStaticMarkup(createElement(LastDays, { rows, now }));
  assert.match(card, /<h2[^>]*>Last 7 days<span class="c-count">.*?2.*?<\/span><\/h2>/, "the count is the week's, not the inbox's");
  assert.equal(card.match(/<li /g)?.length, 7);
  assert.match(card, /data-tip="Survival is up\."/, "a bar says its entry as its tooltip");
  assert.match(card, /c-day-mark-flag c-tone-err" data-tip="Budget alert"/);
  assert.doesNotMatch(card, /Long ago/);
  assert.match(card, /: 1 notification<\/span>/, "a day says its date and count to a screen reader");
  const model = (notifications: RootHomeModel["notifications"]): RootHomeModel => ({ status: "ready", running: null, games: null, hosts: null, hostCount: 0, attention: null, thisMonth: null, openInbox: null, notifications, refresh: { id: "refresh", label: "Refresh", run: () => undefined } });
  const loading = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model: model({ status: "loading" }) }));
  assert.equal(loading.match(/class="c-day"/g)?.length, 7, "the days stand while the inbox loads");
  const failed = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model: model({ status: "error", error: "x", kind: "failed", retry: { id: "retry", label: "Retry", run: () => undefined } }) }));
  assert.doesNotMatch(failed, /c-days/, "one failure, said once, by Notifications");
});
