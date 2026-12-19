import "./support/browser.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { STAGE_BEATS, STAGE_CHAPTERS, STAGE_STILL, STAGE_TICKS, chapterTick, stageDetails, stageFrame } from "../src/core/door-stage.ts";
import { STAGE_GAME, WAY_VERBS, stageLinks, stageWorld } from "../src/demo/landing.ts";
import { en } from "../src/i18n/en.ts";
import { Evening, HeroWorld, StageRest, Ways } from "../src/screens/LandingParts.tsx";
import { DoorStage } from "../src/skins/console/DoorStage.tsx";
import { stageAt } from "./support/stage.ts";

const world = stageWorld();
const now = Date.parse("2026-12-05T12:00:00.000Z");
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const render = (tick: number) => renderToStaticMarkup(createElement(DoorStage, { stage: stageAt(tick), game: STAGE_GAME, world: world.world, links: stageLinks(), rest: createElement(StageRest) }));

// The front door's stage: one session of one world, one timeline driving the rail, the hero's world, the world's page
// and the three ways in.

test("the stage's timeline: the session, its host, its players and its operation agree at every tick", () => {
  assert.deepEqual([...new Set(STAGE_BEATS.map((beat) => beat.chapter))], [...STAGE_CHAPTERS], "the five beats play in order, each once");
  assert.deepEqual([...new Set(STAGE_BEATS.map((beat) => beat.state))], ["stopped", "starting", "running", "stopping"], "stopped, starting, running, stopping, and stopped again");
  for (let tick = 0; tick < STAGE_TICKS; tick += 1) {
    const frame = stageFrame(tick, world, { now });
    const beat = STAGE_BEATS[tick]!;
    assert.equal(frame.status.kind, { stopped: "off", starting: "progress", running: "ok", stopping: "progress" }[frame.state], `tick ${tick}: the status is the state's`);
    assert.notEqual(frame.host.label, frame.status.label, `tick ${tick}: the host's state in its own words, so no state is said twice`);
    assert.equal(frame.glance.live, frame.state !== "stopped", `tick ${tick}: the hero stands from the start to the end of the stop`);
    assert.equal(frame.progress !== null, frame.state === "starting" || frame.state === "stopping", `tick ${tick}: an operation runs only while the session changes`);
    if (frame.progress) assert.ok(frame.progress.step, `tick ${tick}: a running operation names its step`);
    // Only a running session knows its players, its address and its uptime.
    assert.equal(frame.glance.players !== null, frame.state === "running", `tick ${tick}: players`);
    assert.equal(frame.glance.address !== null, frame.state === "running", `tick ${tick}: address`);
    assert.equal(frame.glance.launchedAt !== null, frame.state === "running", `tick ${tick}: uptime`);
    // The rail's lit beats are the ticks a server runs for; the dashed ones are the ticks it is off.
    assert.equal(frame.chapter === "asks" || frame.chapter === "sleeps", frame.state === "stopped", `tick ${tick}: storage only exactly while the world is stopped`);
    // The idle stop: nobody is online on the tick before the stop begins.
    if (beat.state === "stopping" && STAGE_BEATS[tick - 1]!.state === "running") assert.equal(STAGE_BEATS[tick - 1]!.players, 0, "the stop follows a tick with nobody online");
    assert.ok(frame.chapterShare > 0 && frame.chapterShare <= 1, `tick ${tick}: the beat's share`);
    assert.ok(Date.parse(frame.backupAt) <= now, `tick ${tick}: the newest backup is a past stop's`);
  }
  assert.equal(stageFrame(STAGE_TICKS - 1, world).chapterShare, 1, "the hour reaches the rail's end on the last tick");
  assert.equal(stageFrame(chapterTick("sleeps"), world, { now }).backupAt, new Date(now).toISOString(), "every stop keeps a backup: the stop that just ended");
  assert.deepEqual([0, 1, 2].map((loop) => stageFrame(0, world, { loop }).way), ["panel", "telegram", "agent"], "each way in asks in turn");
  assert.ok(stageFrame(0, world).asked, "a loop begins with someone asking");
});

test("the stage's stills: each beat has a frame that shows it while the loop stands", () => {
  for (const chapter of STAGE_CHAPTERS) {
    assert.equal(stageFrame(STAGE_STILL[chapter], world).chapter, chapter);
    assert.equal(stageFrame(chapterTick(chapter), world).chapter, chapter);
  }
  assert.equal(stageFrame(STAGE_STILL.asks, world).state, "stopped");
  assert.equal(stageFrame(STAGE_STILL.wakes, world).state, "starting");
  assert.equal(stageFrame(STAGE_STILL.join, world).glance.players, 4, "every friend is online in the still a person with reduced motion sees");
  assert.equal(stageFrame(STAGE_STILL.leaves, world).progress?.step, en["landing.stepSaving"], "the stop is shown saving");
  assert.equal(stageFrame(STAGE_STILL.sleeps, world).state, "stopped");
  assert.deepEqual(stageDetails(stageFrame(STAGE_STILL.sleeps, world)).map((detail) => detail.value.type), ["status", "release", "time"]);
  const source = read("../src/core/door-stage.ts");
  assert.match(source, /chapter \?\? \(prefersReducedMotion\(\) \? "join" : null\)/, "a person who asked for less motion finds the loop stopped, with friends online");
  assert.match(source, /useState\(held === null\)/);
});

test("the stage draws the console's own parts, compact: the world's header with its verb, the hero or the rest in its place, the facts, and no list", () => {
  const running = render(STAGE_STILL.join);
  assert.match(running, /<div aria-label="Example data" class="c-page" data-layout="page" role="group">/, "a page of its own, named as an example");
  assert.match(running, /<h2 aria-current="page" tabindex="-1" data-cut="Survival">Survival<\/h2>/, "the stage titles itself with an h2: the front door keeps the one h1");
  assert.doesNotMatch(running, /<h1/);
  assert.match(running, /class="c-status c-tone-ok" data-status="ok"/);
  assert.match(running, /data-action="session.stop"/, "a running world offers Stop");
  assert.match(running, /class="c-card c-card-panel c-hero c-hero-tint-teal c-hero-live"/, "the session's hero, in the game's tint");
  assert.match(running, /play\.example\.test:25565/, "an address that is plainly an example");
  assert.doesNotMatch(running, /c-tracklist|landing-stage-rest/, "no notifications list, and no rest while the session lives");
  assert.doesNotMatch(running, /[$€£]|\bUSD\b/, "no invented money figures");
  for (const href of Object.values(stageLinks())) assert.match(href, /^\/\?demo#\//, "the stage's links lead into the demo");
  const stopped = render(STAGE_STILL.sleeps);
  assert.doesNotMatch(stopped, /c-hero/, "a stopped world has no hero");
  assert.match(stopped, /<div class="landing-stage-rest">.*Storage only/s, "the world asleep stands in the hero's place, with what it costs then");
  assert.match(stopped, /data-action="session.start"/);
  assert.match(stopped, /class="c-btn c-btn-primary"/, "Start is the primary action");
  const starting = render(STAGE_STILL.wakes);
  assert.match(starting, /aria-busy="true"[^>]*data-action="session.start"/, "the verb is busy while the start runs");
  assert.match(starting, /Waiting for the host|Launching the host|Starting the server/);
});

test("the rail is the stage's chapters: five beats as controls, the one it plays marked, the hour on the rail, and a control that stops the loop", () => {
  const playing = renderToStaticMarkup(createElement(Evening, { stage: stageAt(STAGE_STILL.wakes, { playing: true }) }));
  assert.match(playing, /<ol aria-label="One evening" class="landing-evening" data-playing=""/);
  assert.deepEqual([...playing.matchAll(/<button(?: aria-current="step")? class="landing-beat[^"]*" data-beat="(\w+)" type="button">/g)].map((match) => match[1]), [...STAGE_CHAPTERS]);
  assert.equal(playing.match(/aria-current="step"/g)?.length, 1);
  assert.match(playing, /aria-current="step" class="landing-beat landing-beat-lit" data-beat="wakes"/, "the beat the stage plays is marked for a screen reader");
  assert.deepEqual([...playing.matchAll(/class="landing-beat( landing-beat-lit)?" data-beat/g)].map((match) => match[1] !== undefined), [false, true, true, true, false], "the rail is lit only while the server runs");
  assert.deepEqual([...playing.matchAll(/class="landing-beat-cost">([^<]+)</g)].map((match) => match[1]), ["Storage only", "Server on", "Storage only"]);
  assert.match(playing, /aria-pressed="false"[^>]*aria-label="Pause the example"|aria-label="Pause the example"[^>]*aria-pressed="false"/, "the loop can be stopped (WCAG 2.2.2)");
  assert.match(playing, /--landing-hour:0\.\d+/, "the hour stands where the stage's clock is");
  const still = renderToStaticMarkup(createElement(Evening, { stage: stageAt(STAGE_STILL.join) }));
  assert.doesNotMatch(still, /data-playing/, "a stage that stands shows every beat in full");
  assert.doesNotMatch(still.replace(/<svg.*?<\/svg>/gs, "").replace(/style="[^"]*"/g, ""), /\d|[$€£]/, "no invented figure");
});

test("the hero's world lives the stage's evening: asleep, its top lit, all of it lit with a square for each friend online", () => {
  const at = (tick: number) => renderToStaticMarkup(createElement(HeroWorld, { frame: stageFrame(tick, world) }));
  assert.match(at(STAGE_STILL.asks), /landing-world-asleep.*landing-friends-away/s);
  assert.match(at(STAGE_STILL.wakes), /landing-world-waking/);
  const full = at(STAGE_STILL.join);
  assert.match(full, /landing-world-awake/);
  assert.doesNotMatch(full, /landing-friend-gone|landing-friends-away/, "four online, four squares");
  assert.equal(at(chapterTick("leaves")).match(/landing-friend-gone/g)?.length, 2, "two of four have left");
  assert.match(at(STAGE_STILL.sleeps), /landing-world-asleep/);
});

test("the three ways in are controls of the one stage, each with the same state, named as the code names them", () => {
  const bot = read("../../lambdas/src/bot/bot.ts");
  assert.ok(bot.includes(`bot.command("${WAY_VERBS.telegram.start.slice(1)}"`), "the bot answers the start command the page names");
  assert.equal(WAY_VERBS.telegram.stop, null, "the bot has no stop command, and the page names none");
  const tools = (JSON.parse(read("../../mcp/src/tools.generated.json")) as { name: string }[]).map((tool) => tool.name);
  assert.ok(tools.includes(WAY_VERBS.agent.start) && tools.includes(WAY_VERBS.agent.stop!), "the agent's tools exist");
  const stopped = renderToStaticMarkup(createElement(Ways, { stage: stageAt(STAGE_STILL.sleeps), labelledBy: "ways" }));
  assert.deepEqual([...stopped.matchAll(/data-cell="(\w+)"/g)].map((match) => match[1]), ["panel", "telegram", "agent"]);
  assert.deepEqual([...stopped.matchAll(/data-action="([\w.]+)"/g)].map((match) => match[1]), ["way.panel", "way.telegram", "way.agent"]);
  assert.match(stopped, />\/server_start</);
  assert.match(stopped, />start_world</);
  assert.equal(stopped.match(/data-status="off"/g)?.length, 3, "the same state through every way");
  const running = renderToStaticMarkup(createElement(Ways, { stage: stageAt(STAGE_STILL.join), labelledBy: "ways" }));
  assert.match(running, />stop_world</, "an agent stops a running world by its own tool");
  assert.match(running, /aria-disabled="true"[^>]*data-action="way.telegram"|data-action="way.telegram"[^>]*aria-disabled="true"/, "the bot's start is refused while the world is up");
  assert.equal(running.match(/data-status="ok"/g)?.length, 3);
  const asking = renderToStaticMarkup(createElement(Ways, { stage: stageAt(STAGE_STILL.wakes), labelledBy: "ways" }));
  assert.equal(asking.match(/landing-cell-asking/g)?.length, 1, "the way that asked for this session is marked");
});

test("the landing runs one clock for the rail, the hero's world, the stage and the ways in", () => {
  const source = read("../src/screens/LandingScreen.tsx");
  assert.equal((source.match(/useDoorStage\(/g) ?? []).length, 1);
  for (const part of [/<HeroWorld frame=\{stage\.frame\}/, /<Evening stage=\{stage\}/, /<DoorStage .*stage=\{stage\}/, /<Ways [^>]*stage=\{stage\}/]) assert.match(source, part);
});
