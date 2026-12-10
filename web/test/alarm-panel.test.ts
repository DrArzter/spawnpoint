import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { action } from "../src/core/actions.ts";
import { alarmView } from "../src/core/inbox.ts";
import type { InboxEntry } from "../src/api/contract.ts";
import { asTitle } from "../src/skins/console/AlarmPanel.tsx";
import { InboxPanel } from "../src/skins/console/InboxPanel.tsx";
import type { AlarmView, InboxModel } from "../src/core/models.ts";

const entry = (alarm: string, state: string): InboxEntry => ({ id: "e1", topic: "alarms.state_changed", message: "notification.alarmsStateChanged", severity: "warning", args: { alarm, state }, at: "2026-12-01T10:00:00Z", read: true, link: null } as unknown as InboxEntry);
const close = action("alarm.back", "Back to Notifications", () => undefined);
const inbox = (alarm: AlarmView | null): InboxModel => ({ open: action("inbox.show", "Notifications", () => undefined), close: action("inbox.close", "Close", () => undefined), shown: true, unread: 0, alarm, rows: { status: "ready", value: { fresh: [], earlier: [] } } });
const drawer = (alarm: AlarmView | null) => renderToStaticMarkup(createElement(InboxPanel, { model: inbox(alarm) }));

test("an alarm the panel knows opens in the inbox's own drawer, in place of the list: its problem as the title, the way back, the state, what it means, what to do, where to look (owner rule)", () => {
  const view = alarmView(entry("spawnpoint-release-reconciler-dangerous-diff", "ALARM"), close);
  assert.ok(view);
  assert.equal(view.status.kind, "warning");
  const markup = drawer(view);
  assert.equal(markup.match(/<dialog/g)?.length, 1, "one drawer, never a second over or after the inbox");
  assert.match(markup, /<h2[^>]*>A release that points to something missing<\/h2>/);
  assert.match(markup, /data-action="alarm.back"/);
  assert.doesNotMatch(markup, /inbox.empty|No notifications/, "the list gives way to the alarm");
  assert.match(drawer(null), /<h2[^>]*>Notifications<\/h2>/);
  for (const words of ["What it means", "What to do", "Where to look", "Alarm in AWS", "/aws/lambda/spawnpoint-release-reconciler", "spawnpoint-release-reconciler-dangerous-diff"]) assert.ok(markup.includes(words), words);
});

test("a resolved alarm reads as resolved; an alarm with nowhere to look draws no such line", () => {
  const view = alarmView(entry("spawnpoint-running-hours", "OK"), close);
  assert.equal(view?.status.kind, "ok");
  assert.doesNotMatch(drawer(view!), /Where to look/);
});

test("an alarm the panel does not know has no detail", () => {
  assert.equal(alarmView(entry("someone-elses-alarm", "ALARM"), close), null);
});

test("a phrase becomes a title by its first letter", () => {
  assert.equal(asTitle("a world that failed to start"), "A world that failed to start");
});
