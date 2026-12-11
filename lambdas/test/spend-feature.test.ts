import "./support/api-environment.ts";

import assert from "node:assert/strict";
import test from "node:test";

import type { Identity } from "../src/access/domain.ts";
import type { SpendReading, SpendSource } from "../src/control-plane/spend.ts";
import type { Spend } from "../../contract/spend.ts";
import type { AccessTable } from "../src/access/table.ts";
import { dynamoSpendStore, type SpendStore } from "../src/control-plane/spend-store.ts";
import { createDispatcher } from "../src/handlers/api/dispatcher.ts";
import { composeRoutes, permissionRoute } from "../src/handlers/api/routing.ts";
import { SPEND_RETRY_MS, SPEND_TTL_MS, spendFeature } from "../src/handlers/api/spend.ts";

// The spend feature against its port (ADR-0124): a read is cached for hours,
// shared between callers, and kept when a later one fails.

const reading: SpendReading = {
  currency: "USD",
  days: [{ date: "2026-12-01", estimated: false, services: [{ service: "EC2", amount: 2 }] }],
  forecastRemaining: 8,
  forecastFrom: "2026-12-11",
  budget: 20,
};

function fixture(start = "2026-12-11T09:00:00Z", store?: SpendStore) {
  let clock = Date.parse(start);
  let reads = 0;
  let failing = false;
  let release: (() => void) | null = null;
  let hold = false;
  const source: SpendSource = {
    read: async () => {
      reads += 1;
      if (hold) await new Promise<void>((resolve) => { release = resolve; });
      if (failing) throw new Error("throttled");
      return reading;
    },
  };
  const logged: string[] = [];
  const feature = spendFeature({ source, ...(store ? { store } : {}), now: () => new Date(clock), log: { error: (message) => { logged.push(message); } } });
  return {
    feature, logged,
    reads: () => reads,
    advance: (ms: number) => { clock += ms; },
    fail: (value: boolean) => { failing = value; },
    holdReads: () => { hold = true; },
    finishRead: () => { hold = false; release?.(); },
  };
}

test("the answer carries the shaped figures and when they were read", async () => {
  const f = fixture();
  const answer = await f.feature.spend();
  assert.equal(answer.statusCode, 200);
  const body = JSON.parse(answer.body);
  assert.equal(body.monthToDate, 2);
  assert.equal(body.forecast, 10);
  assert.equal(body.budget, 20);
  assert.equal(body.fetchedAt, "2026-12-11T09:00:00.000Z");
});

test("a read serves for six hours, then the next request reads again", async () => {
  const f = fixture();
  await f.feature.spend();
  f.advance(SPEND_TTL_MS - 1);
  await f.feature.spend();
  assert.equal(f.reads(), 1);
  f.advance(1);
  await f.feature.spend();
  assert.equal(f.reads(), 2);
});

test("requests that arrive during a read share it", async () => {
  const f = fixture();
  f.holdReads();
  const answers = [f.feature.spend(), f.feature.spend(), f.feature.spend()];
  await new Promise((resolve) => setImmediate(resolve));
  f.finishRead();
  assert.deepEqual((await Promise.all(answers)).map((answer) => answer.statusCode), [200, 200, 200]);
  assert.equal(f.reads(), 1);
});

test("a failed read keeps the last good figures, and is not repeated on every request", async () => {
  const f = fixture();
  await f.feature.spend();
  f.advance(SPEND_TTL_MS);
  f.fail(true);
  assert.equal((await f.feature.spend()).statusCode, 200, "the old figures, not an error");
  assert.equal(f.reads(), 2);
  await f.feature.spend();
  assert.equal(f.reads(), 2, "no new read within the retry delay");
  f.advance(SPEND_RETRY_MS);
  await f.feature.spend();
  assert.equal(f.reads(), 3);
  assert.equal(f.logged.length, 2);
});

test("with no good figures yet, a failed read is 503 spend_unavailable", async () => {
  const f = fixture();
  f.fail(true);
  const answer = await f.feature.spend();
  assert.equal(answer.statusCode, 503);
  assert.equal(JSON.parse(answer.body).error, "spend_unavailable");
  f.fail(false);
  assert.equal((await f.feature.spend()).statusCode, 503, "still waiting out the retry delay");
  f.advance(SPEND_RETRY_MS);
  assert.equal((await f.feature.spend()).statusCode, 200);
});

test("the deployed route needs cost.read: the dispatcher refuses an identity without it, before anything is read", async () => {
  const { routes } = await import("../src/handlers/api/route-table.ts");
  assert.deepEqual(routes["GET /spend"]?.access, { kind: "permission", permission: "cost.read" });
  const { builtInRoles } = await import("../src/access/domain.ts");
  assert.deepEqual(Object.values(builtInRoles).filter((role) => role.permissions.includes("cost.read")).map((role) => role.id), ["owner"]);
  const handler = createDispatcher(composeRoutes({ "GET /spend": routes["GET /spend"]! }), {
    caller: async () => ({ provider: "telegram", subject: "1", displayName: "x", username: null, email: null, photoUrl: null }),
    resolveIdentity: async () => ({ id: "op", displayName: "Op", roleId: "operator", directGrants: [] }) satisfies Identity,
    panelOrigins: ["https://panel.example"],
  });
  const refused = await handler({ routeKey: "GET /spend" });
  assert.equal(refused.statusCode, 403);
  assert.equal(JSON.parse(refused.body).error, "forbidden");
});

test("with the permission, the dispatcher reaches the feature", async () => {
  const f = fixture();
  const handler = createDispatcher(composeRoutes({ "GET /spend": permissionRoute("cost.read", () => f.feature.spend()) }), {
    caller: async () => ({ provider: "telegram", subject: "1", displayName: "x", username: null, email: null, photoUrl: null }),
    resolveIdentity: async () => ({ id: "own", displayName: "Own", roleId: "owner", directGrants: [] }) satisfies Identity,
    panelOrigins: ["https://panel.example"],
  });
  assert.equal((await handler({ routeKey: "GET /spend" })).statusCode, 200);
  assert.equal(f.reads(), 1);
});

// The shared copy: one read of Cost Explorer for every container.

function memoryStore() {
  let kept: Spend | null = null;
  const store: SpendStore = { load: async () => kept, save: async (spend) => { kept = spend; } };
  return { store, kept: () => kept, put: (spend: Spend | null) => { kept = spend; } };
}

test("a second container serves the stored figures and reads nothing", async () => {
  const shared = memoryStore();
  const first = fixture("2026-12-11T09:00:00Z", shared.store);
  await first.feature.spend();
  assert.equal(first.reads(), 1);
  assert.equal(shared.kept()?.fetchedAt, "2026-12-11T09:00:00.000Z", "the read is stored");
  const second = fixture("2026-12-11T14:00:00Z", shared.store);
  assert.equal((await second.feature.spend()).statusCode, 200);
  assert.equal(second.reads(), 0, "a cold start pays Cost Explorer nothing");
});

test("a stored read older than six hours is read again and stored", async () => {
  const shared = memoryStore();
  await fixture("2026-12-11T09:00:00Z", shared.store).feature.spend();
  const later = fixture("2026-12-11T15:00:00Z", shared.store);
  await later.feature.spend();
  assert.equal(later.reads(), 1);
  assert.equal(shared.kept()?.fetchedAt, "2026-12-11T15:00:00.000Z");
});

test("when the read fails, the stored figures are served, however old", async () => {
  const shared = memoryStore();
  await fixture("2026-12-11T09:00:00Z", shared.store).feature.spend();
  const later = fixture("2026-12-12T09:00:00Z", shared.store);
  later.fail(true);
  const answer = await later.feature.spend();
  assert.equal(answer.statusCode, 200);
  assert.equal(JSON.parse(answer.body).fetchedAt, "2026-12-11T09:00:00.000Z");
  await later.feature.spend();
  assert.equal(later.reads(), 1, "the retry delay holds");
});

test("a store that fails costs nothing but the sharing", async () => {
  const broken: SpendStore = { load: async () => { throw new Error("denied"); }, save: async () => { throw new Error("denied"); } };
  const f = fixture("2026-12-11T09:00:00Z", broken);
  assert.equal((await f.feature.spend()).statusCode, 200);
  assert.equal(f.logged.length, 2);
});

test("the store keeps one item under the spend key, with snake_case attributes", async () => {
  const puts: Array<Record<string, unknown>> = [];
  let item: Record<string, unknown> | undefined;
  const table = {
    get: async () => ({ Item: item }),
    put: async (input: { Item: Record<string, unknown> }) => { puts.push(input.Item); item = input.Item; },
  } as unknown as AccessTable;
  const store = dynamoSpendStore(table, "access");
  assert.equal(await store.load(), null);
  const spend = { currency: "USD", fetchedAt: "2026-12-11T09:00:00.000Z" } as Spend;
  await store.save(spend);
  assert.deepEqual(Object.keys(puts[0]!).sort(), ["fetched_at", "figures", "pk", "sk"]);
  assert.equal(puts[0]!.pk, "SPEND");
  assert.deepEqual(await store.load(), spend);
});
