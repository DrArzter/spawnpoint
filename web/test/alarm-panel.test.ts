import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { action } from "../src/core/actions.ts";
import { alarmView } from "../src/core/inbox.ts";
import type { InboxEntry } from "../src/api/contract.ts";
import { AlarmPanel, asTitle } from "../src/skins/console/AlarmPanel.tsx";

const entry = (alarm: string, state: string): InboxEntry => ({ id: "e1", topic: "alarms.state_changed", message: "notification.alarmsStateChanged", severity: "warning", args: { alarm, state }, at: "2026-12-01T10:00:00Z", read: true, link: null } as unknown as InboxEntry);
const close = action("alarm.close", "Close", () => undefined);

test("an alarm the panel knows opens a drawer: its problem as the title, the state, what it means, what to do, where to look", () => {
  const view = alarmView(entry("spawnpoint-release-reconciler-dangerous-diff", "ALARM"), close);
  assert.ok(view);
  assert.equal(view.status.kind, "warning");
  const markup = renderToStaticMarkup(createElement(AlarmPanel, { alarm: view }));
  assert.match(markup, /<h2[^>]*>A release that points to something missing<\/h2>/);
  for (const words of ["What it means", "What to do", "Where to look", "Alarm in AWS", "/aws/lambda/spawnpoint-release-reconciler", "spawnpoint-release-reconciler-dangerous-diff"]) assert.ok(markup.includes(words), words);
});

test("a resolved alarm reads as resolved; an alarm with nowhere to look draws no such line", () => {
  const view = alarmView(entry("spawnpoint-running-hours", "OK"), close);
  assert.equal(view?.status.kind, "ok");
  assert.doesNotMatch(renderToStaticMarkup(createElement(AlarmPanel, { alarm: view! })), /Where to look/);
});

test("an alarm the panel does not know has no drawer", () => {
  assert.equal(alarmView(entry("someone-elses-alarm", "ALARM"), close), null);
});

test("a phrase becomes a title by its first letter", () => {
  assert.equal(asTitle("a world that failed to start"), "A world that failed to start");
});
