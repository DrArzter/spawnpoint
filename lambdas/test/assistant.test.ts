import assert from "node:assert/strict";
import test from "node:test";

import type { AccessTable } from "../src/access/table.ts";
import { assistantConfigFromEnv, costMicroUsd } from "../src/control-plane/assistant.ts";
import { tableAssistantBudget } from "../src/control-plane/assistant-store.ts";
import { capabilitiesForRoutes } from "../src/handlers/api/capabilities.ts";

// The assistant's settings, limits and budget store (ADR-0094, ADR-0096),
// against fakes. No model is called.

const env = {
  ASSISTANT_ENABLED: "true",
  ASSISTANT_MONTHLY_CAP_USD: "5",
  ASSISTANT_HAIKU_MODEL_ID: "eu.anthropic.claude-haiku-5-5",
  ASSISTANT_SONNET_MODEL_ID: "eu.anthropic.claude-sonnet-5-5",
  ASSISTANT_PRICES: JSON.stringify({ haiku: { input: 0.1, output: 0.5 }, sonnet: { input: 2, output: 10 } }),
};

test("the assistant is on only when switched on and fully set", () => {
  const config = assistantConfigFromEnv(env);
  assert.equal(config.enabled, true);
  assert.equal(config.monthlyCapUsd, 5);
  assert.deepEqual(config.prices.sonnet, { input: 2, output: 10 });
  assert.equal(assistantConfigFromEnv({ ...env, ASSISTANT_ENABLED: "false" }).enabled, false);
  assert.equal(assistantConfigFromEnv({ ...env, ASSISTANT_PRICES: "{}" }).enabled, false, "a missing price turns it off");
  assert.equal(assistantConfigFromEnv({ ...env, ASSISTANT_PRICES: "not json" }).enabled, false);
  assert.equal(assistantConfigFromEnv({ ...env, ASSISTANT_MONTHLY_CAP_USD: "0" }).enabled, false, "no cap, no assistant");
  assert.equal(assistantConfigFromEnv({ ...env, ASSISTANT_SONNET_MODEL_ID: "" }).enabled, false);
  assert.equal(assistantConfigFromEnv({}).enabled, false);
});

test("a reply costs its tokens at the model's price, in millionths of a dollar", () => {
  assert.equal(costMicroUsd({ inputTokens: 1000, outputTokens: 500 }, { input: 2, output: 10 }), 7000);
  assert.equal(costMicroUsd({ inputTokens: 3, outputTokens: 1 }, { input: 0.1, output: 0.5 }), 1, "a fraction rounds up");
});

function recordingTable(fail: (kind: string) => boolean = () => false) {
  const calls: { kind: string; input: Record<string, unknown> }[] = [];
  const conditionFailed = Object.assign(new Error("condition"), { name: "ConditionalCheckFailedException" });
  const record = (kind: string) => async (input: unknown) => {
    calls.push({ kind, input: input as Record<string, unknown> });
    if (fail(kind)) throw conditionFailed;
    return {};
  };
  const table: AccessTable = {
    get: async (input) => { calls.push({ kind: "get", input: input as Record<string, unknown> }); return {}; },
    put: record("put"), update: record("update"), delete: record("delete"),
    query: async () => ({}), scan: async () => ({}), transact: record("transact"),
  };
  return { table, calls };
}

test("the day's count stops at its limit and the month's spend adds up", async () => {
  const full = recordingTable((kind) => kind === "update");
  assert.equal(await tableAssistantBudget(full.table, "access").claimDailyUse("identity-1", "2026-11-24", 20), false);
  const open = recordingTable();
  const budget = tableAssistantBudget(open.table, "access", () => new Date("2026-11-24T12:00:00Z"));
  assert.equal(await budget.claimDailyUse("identity-1", "2026-11-24", 20), true);
  assert.deepEqual(open.calls[0]!.input.Key, { pk: "ASSISTANT_USE#identity-1", sk: "2026-11-24" });
  assert.equal((open.calls[0]!.input.ExpressionAttributeValues as Record<string, unknown>)[":limit"], 20);
  await budget.addSpend("2026-11", 3000);
  assert.deepEqual(open.calls[1]!.input.Key, { pk: "ASSISTANT_SPEND", sk: "2026-11" });
  assert.match(String(open.calls[1]!.input.UpdateExpression), /ADD micro_usd :cost/);
  assert.equal(await budget.monthlySpend("2026-11"), 0);
});

test("a switched-off capability is not advertised although its route exists", () => {
  const routes = { "GET /assistant/conversations": 1, "POST /games/{gameId}/worlds/{worldId}/log": 1 };
  assert.deepEqual(capabilitiesForRoutes(routes), ["worldLog", "assistant"]);
  assert.deepEqual(capabilitiesForRoutes(routes, new Set(["assistant"])), ["worldLog"]);
});
