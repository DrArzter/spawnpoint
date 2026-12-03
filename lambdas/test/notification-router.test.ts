import assert from "node:assert/strict";
import test from "node:test";

import { refusal, topicById, topics } from "../src/notifications/catalogue.ts";
import { parseMarkRead } from "../src/notifications/inbox.ts";
import { route, type Audience, type NotificationStore } from "../src/notifications/router.ts";
import { accessNotification } from "../src/notifications/sources/access.ts";
import { alertNotification } from "../src/notifications/sources/alerts.ts";
import { directNotification } from "../src/notifications/sources/direct.ts";
import { executionNotification } from "../src/notifications/sources/step-functions.ts";
import { topicMessage, type NotifyEvent } from "../src/notifications/topic.ts";
import { permissions } from "../src/access/domain.ts";
import type { ExecutionEvent } from "../src/domain/notifications.ts";

const at = "2026-12-03T10:00:00.000Z";
const games = { ids: ["minecraft", "zomboid"], legacy: "minecraft" };

test("every topic has a unique id of its module, a known permission and its message id", () => {
  const ids = topics.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of topics) {
    assert.match(entry.id, /^[a-z]+\.[a-z_]+$/, entry.id);
    assert.equal(entry.module, entry.id.split(".")[0]);
    assert.equal(entry.message, topicMessage(entry.id));
    if ("permission" in entry.audience) assert.ok((permissions as readonly string[]).includes(entry.audience.permission), entry.id);
  }
  assert.equal(topicMessage("worlds.stop_failed"), "notification.worldsStopFailed");
});

function recorder(holders: readonly string[] = ["a", "b", "owner"]) {
  const writes: { kind: string; item: Record<string, unknown> }[] = [];
  const asked: string[] = [];
  const audience: Audience = { holders: async (permission) => { asked.push(permission); return holders; } };
  const store: NotificationStore = {
    putEntry: async (item) => { writes.push({ kind: "entry", item }); },
    putEvent: async (item) => { writes.push({ kind: "event", item }); },
  };
  return { writes, asked, audience, store };
}

const event = (overrides: Partial<NotifyEvent> = {}): NotifyEvent => ({
  eventId: "e-1", topic: "worlds.started", at, args: { game: "zomboid", world: "Night" }, link: { gameId: "zomboid", worldId: "w1" }, ...overrides,
});

test("the router writes one entry per holder of the topic's permission, then the event", async () => {
  const { writes, asked, audience, store } = recorder();
  const routed = await route(event(), audience, store);
  assert.deepEqual(routed, { result: "routed", topic: "worlds.started", recipients: 3 });
  assert.deepEqual(asked, ["status.read"]);
  assert.deepEqual(writes.map((write) => write.kind), ["entry", "entry", "entry", "event"]);
  const first = writes[0]!.item;
  assert.equal(first.pk, "INBOX#a");
  assert.equal(first.sk, `${at}#e-1`);
  assert.equal(first.message, "notification.worldsStarted");
  assert.equal(first.ttl, Date.parse(at) / 1000 + 30 * 24 * 3600);
  assert.equal(writes[3]!.item.pk, "EVENT#e-1");
});

test("a self topic reaches only its named people, and an excluded sender never", async () => {
  const { writes, asked, audience, store } = recorder();
  await route(event({ topic: "worlds.invited_you", args: { sender: "Ann", gameName: "Zomboid", world: "Night" }, identityIds: ["x", "sender", "x"], exclude: ["sender"] }), audience, store);
  assert.deepEqual(asked, []);
  assert.deepEqual(writes.filter((write) => write.kind === "entry").map((write) => write.item.pk), ["INBOX#x"]);
});

test("the router refuses an unknown topic, missing or extra arguments, and a self topic with nobody", async () => {
  const { writes, audience, store } = recorder();
  assert.deepEqual(await route(event({ topic: "worlds.exploded" }), audience, store), { result: "refused", topic: "worlds.exploded", reason: "unknown_topic" });
  assert.equal((await route(event({ args: { world: "Night" } }), audience, store) as { reason: string }).reason, "invalid_args");
  assert.equal((await route(event({ args: { game: "zomboid", secret: "x" } }), audience, store) as { reason: string }).reason, "invalid_args");
  assert.equal((await route(event({ args: { game: "x".repeat(301) } }), audience, store) as { reason: string }).reason, "invalid_args");
  assert.equal(refusal(event({ topic: "access.approved", args: { role: "Player" } }), topicById("access.approved")), "no_recipients");
  assert.equal(writes.length, 0);
});

const execution = (overrides: Partial<ExecutionEvent>): ExecutionEvent => ({
  machine: "spawnpoint-start-server", status: "SUCCEEDED", name: "op-1",
  input: { gameId: "zomboid", worldId: "w1", worldName: "Night" }, output: { connectionAddress: "1.2.3.4:16261" },
  error: null, cause: null, ...overrides,
});

test("executions become world topics with the game, the world and a link", () => {
  const started = executionNotification(execution({}), "e", at, games);
  assert.deepEqual(started, {
    eventId: "e", topic: "worlds.started", at,
    args: { game: "zomboid", world: "Night", address: "1.2.3.4:16261" }, link: { gameId: "zomboid", worldId: "w1" },
  });
  assert.equal(executionNotification(execution({ status: "RUNNING", input: { gameId: "zomboid", requestedBy: "Ann" } }), "e", at, games)?.topic, "worlds.starting");
  assert.equal(executionNotification(execution({ status: "FAILED" }), "e", at, games)?.topic, "worlds.start_failed");
  assert.equal(executionNotification(execution({ input: { gameId: "zomboid", move: true } }), "e", at, games)?.topic, "worlds.moved");
});

test("children stay silent and a stop speaks only when it failed", () => {
  assert.equal(executionNotification(execution({ name: "op-1-start" }), "e", at, games), null);
  const stop = (error: string | null, name = "op-2") => executionNotification(execution({ machine: "spawnpoint-stop-server", status: error === null ? "SUCCEEDED" : "FAILED", name, error }), "e", at, games)?.topic ?? null;
  assert.equal(stop(null), null);
  assert.equal(stop("Spawnpoint.V2StaleSession"), null);
  assert.equal(stop("Spawnpoint.V2StopRefusedPlayersOnline"), "worlds.stop_cancelled");
  assert.equal(stop("Spawnpoint.V2StopRefusedPlayersOnline", "op-idle-1"), null);
  assert.equal(stop("Spawnpoint.HostActivityUnknown"), "worlds.host_activity_unknown");
  assert.equal(stop("States.Timeout"), "worlds.stop_failed");
});

test("promotions, drains and the watchdog map to their modules' topics", () => {
  const promote = executionNotification(execution({ machine: "spawnpoint-promote-release", input: { release: "r7" }, output: { status: "rolled_back", active_release: "r6" } }), "e", at, games);
  assert.deepEqual({ topic: promote?.topic, args: promote?.args, link: promote?.link }, { topic: "releases.rolled_back", args: { release: "r7", active: "r6" }, link: null });
  assert.equal(executionNotification(execution({ machine: "spawnpoint-drain-host-v2", status: "FAILED", input: { hostId: "h1" } }), "e", at, games)?.topic, "hosts.drain_failed");
  assert.equal(executionNotification(execution({ machine: "spawnpoint-idle-watchdog", output: { status: "stopped_idle" } }), "e", at, games)?.topic, "worlds.stopped_idle");
  assert.equal(executionNotification(execution({ machine: "spawnpoint-build-release" }), "e", at, games), null);
});

test("every alert becomes a topic, and none is lost to its shape", () => {
  assert.deepEqual(alertNotification(null, JSON.stringify({ AlarmName: "spawnpoint-running-hours", NewStateValue: "ALARM" }), "m", at).args, { alarm: "spawnpoint-running-hours", state: "ALARM" });
  assert.deepEqual(alertNotification(null, JSON.stringify({ impact: { totalImpact: 12.345 } }), "m", at).args, { impact: "12.35" });
  assert.equal(alertNotification("AWS Budgets: spawnpoint-monthly has exceeded", "prose", "m", at).topic, "costs.budget");
  assert.deepEqual(alertNotification(null, "not json", "m", at), { eventId: "m", at, link: null, topic: "alarms.other", args: { subject: "Alert" } });
});

test("access events tell the approved person and the invited, never the sender", () => {
  const approved = accessNotification("Access Approved", { identityId: "i1", roleName: "Player", telegramChatId: 5, displayName: "Ann" }, "e", at);
  assert.deepEqual(approved?.identityIds, ["i1"]);
  assert.deepEqual(approved?.args, { role: "Player" });
  const invitation = { invitationId: "v", gameId: "zomboid", gameName: "Project Zomboid", worldId: "w1", worldName: "Night", senderIdentityId: "s", senderDisplayName: "Sam" };
  const direct = accessNotification("Game Invitation", { ...invitation, audience: "direct", recipientIdentityIds: ["r"] }, "e", at);
  assert.equal(direct?.topic, "worlds.invited_you");
  assert.deepEqual(direct?.exclude, ["s"]);
  assert.equal(accessNotification("Game Invitation", { ...invitation, audience: "broadcast", recipientIdentityIds: [] }, "e", at)?.topic, "worlds.invited_everyone");
  assert.equal(accessNotification("Something Else", {}, "e", at), null);
});

test("a direct notification carries its detail as the catalogue then checks it", () => {
  const direct = directNotification("costs.budget", { args: { subject: "Budget" }, identityIds: ["a"], link: { gameId: "g" } }, "e", at);
  assert.deepEqual(direct, { eventId: "e", topic: "costs.budget", at, args: { subject: "Budget" }, link: { gameId: "g", worldId: null }, identityIds: ["a"] });
});

test("marking read takes entry ids or all, and nothing else", () => {
  assert.deepEqual(parseMarkRead({ all: true }), { all: true });
  assert.deepEqual(parseMarkRead({ ids: [`${at}#e-1`] }), { ids: [`${at}#e-1`] });
  assert.equal(parseMarkRead({ ids: [] }), null);
  assert.equal(parseMarkRead({ ids: ["INBOX#other"] }), null);
  assert.equal(parseMarkRead({}), null);
});

test("every topic has its message in the panel's catalogues and its words in the panel", async () => {
  const { readFile } = await import("node:fs/promises");
  const web = new URL("../../web/src/", import.meta.url);
  const [en, ru, words] = await Promise.all(["i18n/en.ts", "i18n/ru.ts", "core/notification-text.ts"].map((file) => readFile(new URL(file, web), "utf8")));
  for (const entry of topics) {
    assert.ok(en!.includes(`"${entry.message}":`), `${entry.message} is missing from web/src/i18n/en.ts`);
    assert.ok(ru!.includes(`"${entry.message}":`), `${entry.message} is missing from web/src/i18n/ru.ts`);
    assert.ok(words!.includes(`"${entry.message}": (`), `${entry.message} has no words in web/src/core/notification-text.ts`);
  }
});
