import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DOOR_STEPS, DOOR_STILL_TICK, DOOR_TICKS, doorFrame, doorHostTime } from "../src/core/door-timeline.ts";
import { relativeTime } from "../src/skins/console/ui/Ago.tsx";
import { DoorExample } from "../src/skins/console/DoorExample.tsx";
import { initialState } from "../src/demo/data.ts";

const games = initialState().snapshot.games;

// Step 7, open item 2: the sign-in pages' band is the console's own example, one timeline driving every part.

test("the door's timeline: state, host, host time, budget and inbox agree at every tick, through cold, starting, running and stopped", () => {
  assert.deepEqual(DOOR_STEPS.map((item) => item.step), ["cold", "starting", "running", "stopped"]);
  const now = Date.parse("2026-12-05T12:00:00.000Z");
  let budget = -1;
  for (let tick = 0; tick < DOOR_TICKS; tick += 1) {
    const frame = doorFrame(tick, "Survival", "minecraft", now);
    // The master's look: a starting world has a starting host.
    assert.equal(frame.hostState, { cold: "stopped", starting: "starting", running: "running", stopped: "stopped" }[frame.step], `tick ${tick}: the host follows the step`);
    assert.equal(frame.status.kind, { cold: "off", starting: "progress", running: "ok", stopped: "off" }[frame.step], `tick ${tick}: the state is the step's`);
    assert.notEqual(frame.status.label, "Not created", `tick ${tick}: never "Not created" beside an inbox of earlier runs`);
    assert.notEqual(frame.host.label, frame.status.label, `tick ${tick}: the host's state in its own words, so no state is said twice in the card`);
    if (frame.hostState !== "running") assert.equal(frame.hostSeconds, 0, `tick ${tick}: no host time while the host is not running`);
    if (frame.step === "cold") budget = -1;
    assert.ok(frame.budgetPercent >= budget, `tick ${tick}: the budget never falls within a run`);
    budget = frame.budgetPercent;
    const run = frame.inbox.filter((entry) => entry.id.startsWith("run-"));
    const expected = { cold: [], starting: ["worlds.starting"], running: ["worlds.started", "worlds.starting"], stopped: ["worlds.stopped_idle", "worlds.started", "worlds.starting"] }[frame.step];
    assert.deepEqual(run.map((entry) => entry.topic), expected, `tick ${tick}: the inbox says what this run did, newest first`);
    // Each of this run's entries is as old as its step, by the timeline's own clock: never older than the run's host time allows.
    const started = run.find((entry) => entry.topic === "worlds.started");
    if (started && frame.step === "running") assert.equal(now - Date.parse(started.at), frame.hostSeconds * 1000, `tick ${tick}: "is up" is as old as the host time`);
    for (const [index, entry] of run.entries()) if (index > 0) assert.ok(Date.parse(entry.at) <= Date.parse(run[index - 1]!.at), `tick ${tick}: newest first`);
    // Host running shows a time from 0:00:00 whenever the host runs, a dash otherwise (Cosmo 1a).
    assert.equal(doorHostTime(frame, now) === "—", frame.hostState !== "running", `tick ${tick}: Host running follows the host's state`);
    // No age reads more than the host time beside it (Cosmo 1b): "is up" is floored to the minutes the host has run.
    if (started && frame.hostState === "running") {
      const shown = relativeTime(started.at, now);
      const minutes = Math.floor(frame.hostSeconds / 60);
      const expected = minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
      assert.equal(shown, expected, `tick ${tick}: "is up" ${shown} beside ${doorHostTime(frame, now)}`);
    }
  }
  assert.equal(doorFrame(DOOR_STILL_TICK, "Survival", "minecraft").step, "running", "under reduced motion the example holds a running frame");
});

test("the door's example and the inbox build their rows by one builder, which decides the game once", async () => {
  const { inboxRow } = await import("../src/core/inbox.ts");
  const game = { id: "minecraft", displayName: "Minecraft" } as never;
  const gameOf = (id: string) => (id === "minecraft" ? game : null);
  const base = { id: "x", severity: "success", message: "notification.worldsStarted", args: { game: "minecraft", world: "Survival", address: "a" }, at: "2026-12-05T10:00:00.000Z", read: true } as const;
  assert.equal(inboxRow({ ...base, topic: "worlds.started", link: { gameId: "minecraft", worldId: "survival" } }, gameOf, null).game, game, "by its link");
  assert.equal(inboxRow({ ...base, topic: "worlds.started", link: null }, gameOf, null).game, game, "by a world topic's game");
  assert.equal(inboxRow({ ...base, topic: "releases.promoted", message: "notification.releasesPromoted", args: { release: "1.3" }, link: null }, gameOf, null).game, null, "about no world");
  const source = (await import("node:fs")).readFileSync(new URL("../src/skins/console/DoorExample.tsx", import.meta.url), "utf8");
  assert.match(source, /inboxRow\(/, "the example uses the one builder");
  assert.doesNotMatch(source, /notificationText\(/, "no second path");
});

test("the door's example: no Example data chip, a world's state as a status mark, the host and the budget meter, the games by their marks, an inbox that fills", () => {
  const markup = renderToStaticMarkup(createElement(DoorExample, { games }));
  assert.doesNotMatch(markup, /class="c-chip"/, "no visible Example data chip");
  assert.match(markup, /aria-label="Example data"/, "the band is still named as example to a screen reader");
  assert.match(markup, /class="c-status[^"]*"/, "the lifecycle is a console status mark");
  assert.match(markup, /Stopped/, "it starts cold: stopped, as the inbox's earlier runs say");
  assert.match(markup, /data-preview=""/, "the inbox shows whole rows only");
  assert.doesNotMatch(markup, /c-tracklist-more/, "an illustration's list has no more-row");
  assert.match(markup, /role="meter"/, "the budget is a Meter");
  for (const game of ["Minecraft", "Factorio", "Project Zomboid"]) assert.match(markup, new RegExp(`class="c-game-name-text">${game}<`), game);
  assert.match(markup, /<div class="c-grow" data-layout="grow"><section[^>]*>(?:(?!<\/section>).)*aria-label="Notifications"/s, "the inbox is the example's Grow");
  assert.doesNotMatch(markup, /[$€£]|\bUSD\b/, "no invented money figures");
});

test("sign-in with no way in at all says so as a fact, not an error in red", () => {
  const source = readFileSync(new URL("../src/components/SignIn.tsx", import.meta.url), "utf8");
  assert.match(source, /<output className="signin-note">\{t\("signin.deploymentOffersNoWay"\)\}/, "a status, not an alert");
  assert.doesNotMatch(source, /providersOff|signin\.(telegram|google|telegramGoogle)Off\b/, "a sign-in way that is not offered is not mentioned (owner rule)");
});

test("Join says who sent the link and the role it gives (open item 2)", async () => {
  const { joinLine } = await import("../src/screens/JoinScreen.tsx");
  assert.equal(joinLine({ inviterName: "Riley", roleName: "Viewer" }), "Riley invited you to Spawnpoint as Viewer.");
  assert.equal(joinLine({ inviterName: null, roleName: "Owner" }), "This invitation gives you Owner access.", "the owner's first link names nobody");
  assert.equal(joinLine({ inviterName: "Riley", roleName: null }), "Riley invited you to Spawnpoint.");
  assert.equal(joinLine({ inviterName: null, roleName: null }), null);
});
