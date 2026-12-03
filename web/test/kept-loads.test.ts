import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";

import type { SpawnpointApi } from "../src/api/contract.ts";
import { KeptLoads, keptLoads } from "../src/core/data.ts";
import { freshOf, inboxGroups } from "../src/core/inbox.ts";

// R10: a page that comes back shows what it showed, and a panel that opens again
// shows the groups it will keep; neither starts from a placeholder.

const failure = { status: "error", error: "Request failed", kind: "unavailable" } as const;

test("a kept load opens ready from the last value on its second mount", () => {
  const loads = new KeptLoads();
  assert.deepEqual(loads.start("access.invitations:[true]"), { status: "loading" }, "the first visit has nothing to show yet");
  loads.succeeded("access.invitations:[true]", ["invitation"]);
  assert.deepEqual(loads.start("access.invitations:[true]"), { status: "ready", value: ["invitation"] });
  assert.deepEqual(loads.start("access.invitations:[false]"), { status: "loading" }, "other dependencies are another load");
});

test("a failed refresh keeps the last value; without one the error shows", () => {
  const loads = new KeptLoads();
  assert.deepEqual(loads.failed("profile.linkedAccounts:[]", failure), failure);
  loads.succeeded("profile.linkedAccounts:[]", { password: null });
  assert.equal(loads.failed("profile.linkedAccounts:[]", failure), null, "the kept value stays in its place");
});

test("a load without a key keeps nothing", () => {
  const loads = new KeptLoads();
  loads.succeeded(null, 1);
  assert.deepEqual(loads.start(null), { status: "loading" });
  assert.deepEqual(loads.failed(null, failure), failure);
});

test("kept values belong to one API, so a new session starts empty", () => {
  const first = {} as SpawnpointApi;
  const second = {} as SpawnpointApi;
  keptLoads(first).succeeded("k", 1);
  assert.equal(keptLoads(first), keptLoads(first));
  assert.deepEqual(keptLoads(second).start("k"), { status: "loading" });
});

test("the inbox: what was unread stays under New while open; after closing, every kept entry is Earlier", () => {
  const entries = [{ id: "a", read: false }, { id: "b", read: true }, { id: "c", read: false }];
  const open = inboxGroups(entries, freshOf(entries));
  assert.deepEqual(open.fresh.map((entry) => entry.id), ["a", "c"]);
  assert.deepEqual(open.earlier.map((entry) => entry.id), ["b"]);
  const reopened = inboxGroups(entries, new Set());
  assert.deepEqual(reopened.fresh, [], "closing cleared what was new, so the next open draws its final groups at once");
  assert.deepEqual(reopened.earlier.map((entry) => entry.id), ["a", "b", "c"]);
});
