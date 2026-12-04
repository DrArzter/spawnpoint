import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { rootHomeShows } from "../src/core/Console.tsx";
import type { RootHomeModel } from "../src/core/models.ts";
import { consoleSkin } from "../src/skins/console/index.ts";
import { Meter } from "../src/skins/console/ui/Meter.tsx";

// Step 6: the root Home's cards, each by its own permission, and the Meter contract.

test("root Home: each card shows by its own permission, never by another card's", () => {
  assert.deepEqual(rootHomeShows(new Set()), { running: false, games: false, requests: false, hosts: false, notifications: true });
  assert.deepEqual(rootHomeShows(new Set(["access.manage"])), { running: false, games: false, requests: true, hosts: false, notifications: true }, "requests without status.read");
  assert.deepEqual(rootHomeShows(new Set(["status.read", "metrics.read"])), { running: true, games: true, requests: false, hosts: true, notifications: true });
});

test("root Home: a person with access.manage alone still sees Needs attention", () => {
  const model: RootHomeModel = {
    status: "ready", running: null, games: null, hosts: null,
    requests: { status: "ready", value: [] }, requestActions: () => null,
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.match(markup, /Needs attention/);
  assert.doesNotMatch(markup, /Running now/);
  assert.doesNotMatch(markup, /Worlds by game/);
});

test("Meter: role meter with its values and a spoken label; the value in mono at one width; warn from 85%", () => {
  const calm = renderToStaticMarkup(createElement(Meter, { label: "CPU", value: 42.4, peak: 71 }));
  assert.match(calm, /aria-label="CPU" aria-valuemax="100" aria-valuemin="0" aria-valuenow="42" aria-valuetext="42%" class="c-meter" data-tip="6-hour peak: 71%" role="meter"/);
  assert.match(calm, /c-meter-fill" style="width:42%"/);
  assert.doesNotMatch(calm, /c-mark/);
  const hot = renderToStaticMarkup(createElement(Meter, { label: "Memory", value: 91 }));
  assert.match(hot, /class="c-meter c-meter-warn"/);
  assert.match(hot, /c-mark c-mark-triangle/);
  assert.match(renderToStaticMarkup(createElement(Meter, { label: "CPU", value: null })), /aria-valuetext="Unknown"/);
});
