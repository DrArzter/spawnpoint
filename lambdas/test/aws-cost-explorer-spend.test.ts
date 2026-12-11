import assert from "node:assert/strict";
import test from "node:test";

import { awsCostExplorerSpend } from "../src/control-plane/aws-cost-explorer-spend.ts";

// The Cost Explorer and Budgets adapter against faked clients (ADR-0124): the
// requests it makes and how it reads the answers. Nothing here reaches AWS.

type Sent = Readonly<{ name: string; input: Record<string, any> }>;

const amount = (value: string) => ({ UnblendedCost: { Amount: value, Unit: "USD" } });

function fakes(handlers: Partial<Record<string, (input: Record<string, any>) => unknown>> = {}) {
  const sent: Sent[] = [];
  const answer = async (command: { constructor: { name: string }; input: Record<string, any> }) => {
    sent.push({ name: command.constructor.name, input: command.input });
    const handler = handlers[command.constructor.name];
    if (handler === undefined) throw new Error(`unexpected ${command.constructor.name}`);
    return handler(command.input);
  };
  return { sent, clients: { costExplorer: { send: answer } as never, budgets: { send: answer } as never } };
}

const usage = () => ({
  ResultsByTime: [
    { TimePeriod: { Start: "2026-11-30", End: "2026-12-01" }, Estimated: false, Groups: [{ Keys: ["Amazon EC2"], Metrics: amount("2.00") }] },
    { TimePeriod: { Start: "2026-12-10", End: "2026-12-11" }, Estimated: false, Groups: [{ Keys: ["Amazon EC2"], Metrics: amount("0.70") }, { Keys: ["Amazon S3"], Metrics: amount("0.05") }] },
    { TimePeriod: { Start: "2026-12-11", End: "2026-12-12" }, Estimated: true, Groups: [] },
  ],
});

const now = new Date("2026-12-11T09:30:00Z");
const config = { budgetName: "20$/Month", accountId: "123456789012" };

test("one daily read by service covers last month and this month, before credits", async () => {
  const { sent, clients } = fakes({
    GetCostAndUsageCommand: usage,
    GetCostForecastCommand: () => ({ Total: { Amount: "9.5", Unit: "USD" } }),
    DescribeBudgetCommand: () => ({ Budget: { BudgetLimit: { Amount: "20.0", Unit: "USD" } } }),
  });
  const reading = await awsCostExplorerSpend(clients, config).read(now);

  const read = sent.find((request) => request.name === "GetCostAndUsageCommand")!;
  assert.deepEqual(read.input.TimePeriod, { Start: "2026-11-01", End: "2026-12-12" }, "from the start of last month to the end of today");
  assert.equal(read.input.Granularity, "DAILY");
  assert.deepEqual(read.input.Metrics, ["UnblendedCost"]);
  assert.deepEqual(read.input.GroupBy, [{ Type: "DIMENSION", Key: "SERVICE" }]);
  assert.deepEqual(read.input.Filter, { Not: { Dimensions: { Key: "RECORD_TYPE", Values: ["Credit", "Refund"] } } });
  assert.equal(sent.filter((request) => request.name === "GetCostAndUsageCommand").length, 1);

  assert.equal(reading.currency, "USD");
  assert.equal(reading.forecastRemaining, 9.5);
  assert.equal(reading.budget, 20);
  assert.deepEqual(reading.days.map((day) => [day.date, day.estimated, day.services.length]), [["2026-11-30", false, 1], ["2026-12-10", false, 2], ["2026-12-11", true, 0]]);
});

test("the forecast asks for today to the end of the month", async () => {
  const { sent, clients } = fakes({ GetCostAndUsageCommand: usage, GetCostForecastCommand: () => ({ Total: { Amount: "9.5" } }) });
  await awsCostExplorerSpend(clients, { budgetName: null, accountId: null }).read(now);
  const forecast = sent.find((request) => request.name === "GetCostForecastCommand")!;
  assert.deepEqual(forecast.input.TimePeriod, { Start: "2026-12-11", End: "2027-01-01" });
  assert.equal(forecast.input.Metric, "UNBLENDED_COST");
  assert.equal(forecast.input.Granularity, "MONTHLY");
});

test("the last day of the month has no forecast to ask for", async () => {
  const { sent, clients } = fakes({ GetCostAndUsageCommand: usage });
  const reading = await awsCostExplorerSpend(clients, { budgetName: null, accountId: null }).read(new Date("2026-12-31T23:00:00Z"));
  assert.equal(reading.forecastRemaining, null);
  assert.ok(!sent.some((request) => request.name === "GetCostForecastCommand"));
});

test("a forecast AWS cannot make costs the forecast only: too little history is quiet, any other refusal is logged", async () => {
  const warnings: string[] = [];
  for (const [name, warned] of [["DataUnavailableException", 0], ["AccessDeniedException", 1]] as const) {
    const { clients } = fakes({
      GetCostAndUsageCommand: usage,
      GetCostForecastCommand: () => { throw Object.assign(new Error("no"), { name }); },
    });
    const reading = await awsCostExplorerSpend(clients, { budgetName: null, accountId: null }, (message) => { warnings.push(message); }).read(now);
    assert.equal(reading.forecastRemaining, null, name);
    assert.equal(reading.days.length, 3, "the days are still read");
    assert.equal(warnings.length, warned, name);
    warnings.length = 0;
  }
});

test("no budget is read without its name, and a budget that does not exist is no limit", async () => {
  const unset = fakes({ GetCostAndUsageCommand: usage, GetCostForecastCommand: () => ({ Total: { Amount: "1" } }) });
  assert.equal((await awsCostExplorerSpend(unset.clients, { budgetName: null, accountId: "1" }).read(now)).budget, null);
  assert.ok(!unset.sent.some((request) => request.name === "DescribeBudgetCommand"));

  const missing = fakes({
    GetCostAndUsageCommand: usage, GetCostForecastCommand: () => ({ Total: { Amount: "1" } }),
    DescribeBudgetCommand: () => { throw Object.assign(new Error("gone"), { name: "NotFoundException" }); },
  });
  assert.equal((await awsCostExplorerSpend(missing.clients, config).read(now)).budget, null);
  assert.deepEqual(missing.sent.find((request) => request.name === "DescribeBudgetCommand")?.input, { AccountId: "123456789012", BudgetName: "20$/Month" });
});

test("a budget that fails for another reason fails the read", async () => {
  const { clients } = fakes({
    GetCostAndUsageCommand: usage, GetCostForecastCommand: () => ({ Total: { Amount: "1" } }),
    DescribeBudgetCommand: () => { throw Object.assign(new Error("denied"), { name: "AccessDeniedException" }); },
  });
  await assert.rejects(awsCostExplorerSpend(clients, config).read(now), /denied/);
});

test("a day that comes in two pages is one day, and the next page is asked for by its token", async () => {
  const pages: Record<string, unknown>[] = [
    { NextPageToken: "more", ResultsByTime: [{ TimePeriod: { Start: "2026-12-10", End: "2026-12-11" }, Estimated: false, Groups: [{ Keys: ["Amazon EC2"], Metrics: amount("0.50") }] }] },
    { ResultsByTime: [{ TimePeriod: { Start: "2026-12-10", End: "2026-12-11" }, Estimated: false, Groups: [{ Keys: ["Amazon EC2"], Metrics: amount("0.25") }, { Keys: ["Amazon S3"], Metrics: amount("0.05") }] }] },
  ];
  const tokens: unknown[] = [];
  const { clients } = fakes({
    GetCostAndUsageCommand: (input) => { tokens.push(input.NextPageToken); return pages.shift(); },
    GetCostForecastCommand: () => ({ Total: { Amount: "1" } }),
  });
  const reading = await awsCostExplorerSpend(clients, { budgetName: null, accountId: null }).read(now);
  assert.deepEqual(tokens, [undefined, "more"]);
  assert.equal(reading.days.length, 1);
  assert.deepEqual(reading.days[0]!.services, [{ service: "Amazon EC2", amount: 0.75 }, { service: "Amazon S3", amount: 0.05 }]);
});

test("a read that fails fails whole, so the feature serves its last good figures", async () => {
  const { clients } = fakes({ GetCostAndUsageCommand: () => { throw new Error("throttled"); }, GetCostForecastCommand: () => ({ Total: { Amount: "1" } }) });
  await assert.rejects(awsCostExplorerSpend(clients, { budgetName: null, accountId: null }).read(now), /throttled/);
});
