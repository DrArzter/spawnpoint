import assert from "node:assert/strict";
import test from "node:test";

import type { FlagChange } from "../../contract/flags.ts";
import type { Identity } from "../src/access/domain.ts";
import { flagsFeature } from "../src/handlers/api/flags.ts";

// The Settings page's flags (ADR-0127) against fake ports.

const owner: Identity = { id: "identity-1", displayName: "Owner", roleId: "owner", directGrants: [] };
const routed = ["assistant", "backups", "worldLog"];

function fakes(initial: string) {
  let text = initial;
  let forgotten = 0;
  const changes: FlagChange[] = [];
  const feature = flagsFeature({
    store: { readText: async () => text, writeText: async (next) => { text = next; } },
    flags: { read: async () => ({ off: new Set(), skins: null }), forget: () => { forgotten += 1; } },
    routed: () => routed,
    changes: { append: async (change) => { changes.unshift(change); }, recent: async (limit) => changes.slice(0, limit) },
    now: () => new Date("2026-12-18T12:00:00.000Z"),
  });
  return { feature, text: () => text, forgotten: () => forgotten, changes };
}

const json = (response: { body: string }) => JSON.parse(response.body) as Record<string, unknown>;

test("the page lists every routed capability with its switch", async () => {
  const { feature } = fakes('{"off":["worldLog"],"skins":["console"]}');
  const view = json(await feature.readFlags());
  assert.deepEqual(view.capabilities, [{ id: "assistant", off: false }, { id: "backups", off: false }, { id: "worldLog", off: true }]);
  assert.deepEqual(view.changes, []);
});

test("a change writes only off, keeps skins and unknown names, forgets the cache and is recorded", async () => {
  const { feature, text, forgotten, changes } = fakes('{"off":["worldLog","retired"],"skins":["console"]}');
  const response = await feature.writeFlags(owner, JSON.stringify({ off: ["assistant"] }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(text()), { off: ["retired", "assistant"], skins: ["console"] });
  assert.equal(forgotten(), 1);
  assert.equal(changes.length, 1);
  assert.deepEqual({ ...changes[0], id: "" }, {
    id: "", at: "2026-12-18T12:00:00.000Z", identityId: "identity-1", displayName: "Owner", turnedOff: ["assistant"], turnedOn: ["worldLog"],
  });
});

test("no change writes nothing; an unknown name or a stored value that is not flags is handled", async () => {
  const same = fakes('{"off":["backups"]}');
  await same.feature.writeFlags(owner, JSON.stringify({ off: ["backups"] }));
  assert.equal(same.changes.length, 0);
  assert.equal(same.forgotten(), 0);
  const refused = await same.feature.writeFlags(owner, JSON.stringify({ off: ["consoleGatewayy"] }));
  assert.deepEqual([refused.statusCode, json(refused).error], [400, "unknown_capability"]);
  const broken = fakes("not json");
  await broken.feature.writeFlags(owner, JSON.stringify({ off: ["assistant"] }));
  assert.deepEqual(JSON.parse(broken.text()), { off: ["assistant"] });
});

test("without a flags parameter the page says so", async () => {
  const feature = flagsFeature({
    store: null, flags: { read: async () => ({ off: new Set(), skins: null }) }, routed: () => routed,
    changes: { append: async () => undefined, recent: async () => [] }, now: () => new Date(),
  });
  assert.deepEqual(json(await feature.readFlags()).error, "flags_unavailable");
});
