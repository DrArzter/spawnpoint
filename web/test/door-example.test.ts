import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DOOR_STEPS, DOOR_STILL_TICK, DOOR_TICKS, doorFrame } from "../src/core/door-timeline.ts";
import { DoorExample } from "../src/skins/console/DoorExample.tsx";

// Step 7, open item 2: the sign-in pages' band is the console's own example, one timeline driving every part.

test("the door's timeline: state, host, budget and inbox agree at every tick, through cold, starting, running and stopped", () => {
  assert.deepEqual(DOOR_STEPS.map((item) => item.step), ["cold", "starting", "running", "stopped"]);
  let budget = -1;
  for (let tick = 0; tick < DOOR_TICKS; tick += 1) {
    const frame = doorFrame(tick, "Survival", "minecraft", 0);
    assert.equal(frame.hostRunning, frame.step === "running", `tick ${tick}: the host runs only while the world runs`);
    assert.equal(frame.status.kind, { cold: "absent", starting: "progress", running: "ok", stopped: "off" }[frame.step], `tick ${tick}: the state is the step's`);
    assert.equal(frame.hostSeconds > 0, frame.step === "running" || frame.step === "stopped", `tick ${tick}: host time only once it has run`);
    if (frame.step === "cold") budget = -1;
    assert.ok(frame.budgetPercent >= budget, `tick ${tick}: the budget never falls within a run`);
    budget = frame.budgetPercent;
    const topics = frame.inbox.filter((entry) => entry.id.startsWith("run-")).map((entry) => entry.topic);
    const expected = { cold: [], starting: ["worlds.starting"], running: ["worlds.started", "worlds.starting"], stopped: ["worlds.stopped_idle", "worlds.started", "worlds.starting"] }[frame.step];
    assert.deepEqual(topics, expected, `tick ${tick}: the inbox says what this run did, newest first`);
  }
  assert.equal(doorFrame(DOOR_STILL_TICK, "Survival", "minecraft").step, "running", "under reduced motion the example holds a running frame");
});

test("the door's example: no Example data chip, a world's state as a status mark, the host and the budget meter, the games by their marks, an inbox that fills", () => {
  const markup = renderToStaticMarkup(createElement(DoorExample));
  assert.doesNotMatch(markup, /class="c-chip"/, "no visible Example data chip");
  assert.match(markup, /aria-label="Example data"/, "the band is still named as example to a screen reader");
  assert.match(markup, /class="c-status[^"]*"/, "the lifecycle is a console status mark");
  assert.match(markup, /Not created/, "it starts cold");
  assert.match(markup, /role="meter"/, "the budget is a Meter");
  for (const game of ["Minecraft", "Factorio", "Project Zomboid"]) assert.match(markup, new RegExp(`class="c-game-name-text">${game}<`), game);
  assert.match(markup, /<div class="c-grow" data-layout="grow"><section[^>]*>(?:(?!<\/section>).)*aria-label="Notifications"/s, "the inbox is the example's Grow");
  assert.doesNotMatch(markup, /[$€£]|\bUSD\b/, "no invented money figures");
});
