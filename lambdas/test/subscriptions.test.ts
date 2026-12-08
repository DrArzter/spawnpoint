import assert from "node:assert/strict";
import test from "node:test";

import { defaultSubscriptions, subscriptionKeys, validateSubscriptions } from "../src/access/subscriptions.ts";
import { gameCatalog } from "../src/control-plane/catalog.ts";

test("subscription keys follow the deployed game catalog", () => {
  assert.deepEqual(subscriptionKeys(gameCatalog), [
    "minecraft.started",
    "minecraft.stopped",
    "factorio.started",
    "factorio.stopped",
    "zomboid.started",
    "zomboid.stopped",
    "valheim.started",
    "valheim.stopped",
    "palworld.started",
    "palworld.stopped",
    "invitation.broadcast",
    "invitation.direct",
  ]);
  assert.equal(Object.values(defaultSubscriptions(gameCatalog)).every((value) => value === false), true);
});

test("partial subscription updates normalize to a complete safe document", () => {
  const parsed = validateSubscriptions({ "minecraft.started": true, "invitation.direct": true }, gameCatalog);
  assert.equal(parsed?.["minecraft.started"], true);
  assert.equal(parsed?.["minecraft.stopped"], false);
  assert.equal(parsed?.["invitation.direct"], true);
});

test("unknown keys and non-boolean values are rejected", () => {
  assert.equal(validateSubscriptions({ "minecraft.started": "yes" }, gameCatalog), null);
  assert.equal(validateSubscriptions({ "project-zomboid.started": true }, gameCatalog), null);
  assert.equal(validateSubscriptions([], gameCatalog), null);
});
