import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Spend } from "../src/api/contract.ts";
import { action } from "../src/core/actions.ts";
import type { Loading, RootHomeModel } from "../src/core/models.ts";
import { budgetUsed, foldSpendRows, money, moneyTick, spendChart, spendDay, spendDetails, spendIsEmpty, spendRows } from "../src/core/spend.ts";
import { demoSpend } from "../src/demo/spend.ts";
import { demoSession, PERMISSION_CATALOGUE } from "../src/demo/data.ts";
import { consoleSkin } from "../src/skins/console/index.ts";
import { ThisMonth } from "../src/skins/console/Spend.tsx";
import { TimeSeriesChart } from "../src/skins/console/ui/TimeSeriesChart.tsx";

// The root Home's This month card (ADR-0124): its figures, the series it draws, its states and its permission.

const spend: Spend = {
  currency: "USD",
  monthToDate: 9.12,
  forecast: 17.8,
  lastMonth: 16.4,
  budget: 20,
  thisMonthDaily: Array.from({ length: 15 }, (_, index) => ({ day: index + 1, amount: Math.round((index + 1) * 60.8) / 100 })),
  lastMonthDaily: Array.from({ length: 30 }, (_, index) => ({ day: index + 1, amount: Math.round((index + 1) * 54.66) / 100 })),
  services: [{ name: "Amazon Elastic Compute Cloud - Compute", amount: 6.1 }, { name: "EC2 - Other", amount: 1.65 }],
  otherServices: 1.37,
  asOf: "2026-12-14",
  fetchedAt: "2026-12-15T10:00:00.000Z",
};

const retry = action("home.spend.retry", "Try again", () => undefined);
const render = (state: Loading<Spend>) => renderToStaticMarkup(createElement(ThisMonth, { spend: state }));

test("money reads in the account's currency to the cent, and an axis label drops cents it does not need", () => {
  // The narrow symbol: a dollar is "$" even in British English.
  assert.equal(money(9.12, "USD"), "$9.12");
  assert.equal(money(0, "USD"), "$0.00");
  assert.equal(moneyTick(20, "USD"), "$20");
  assert.equal(moneyTick(2.5, "USD"), "$2.50");
  assert.match(money(9.12, "GBP"), /£9\.12/);
  assert.doesNotThrow(() => money(1, "NOT-A-CODE"), "a currency Intl does not know still reads");
});

test("the budget used is a whole percent, null without a budget, and may pass 100", () => {
  assert.equal(budgetUsed({ monthToDate: 9.12, budget: 20 }), 46);
  assert.equal(budgetUsed({ monthToDate: 25, budget: 20 }), 125);
  assert.equal(budgetUsed({ monthToDate: 9, budget: null }), null);
  assert.equal(budgetUsed({ monthToDate: 9, budget: 0 }), null);
});

test("the four facts: what is known is said, what AWS gave none for is absent, never zero", () => {
  const facts = spendDetails(spend);
  assert.deepEqual(facts.map((fact) => fact.label), ["Month to date", "Forecast", "Last month", "Budget"]);
  assert.deepEqual(facts[0]!.value, { type: "text", text: "$9.12", mono: true });
  assert.equal(facts[1]!.hint, undefined, "no line under the forecast: its words are the label's tooltip");
  assert.equal(facts[1]!.explain, "Spent so far plus the forecast, by month end");
  assert.deepEqual(facts[3]!.value, { type: "meter", label: "Budget used", value: 46 });
  assert.equal(facts[3]!.hint, undefined, "the limit is said once, by the chart's budget line and its key");
  const bare = spendDetails({ ...spend, forecast: null, budget: null });
  assert.deepEqual(bare[1]!.value, { type: "absent", text: "—" });
  assert.equal(bare[1]!.explain, undefined);
  assert.deepEqual(bare[3]!.value, { type: "absent", text: "—" });
  assert.equal(bare[3]!.hint, undefined);
});

test("the chart has a point for each day of this month, a gap for the days not reached, and last month on the same axis", () => {
  const chart = spendChart(spend);
  assert.equal(chart.points.length, 31, "December");
  assert.deepEqual(chart.points[0], { at: "2026-12-01", value: 0.61 });
  assert.equal(chart.points[14]!.value, 9.12);
  assert.equal(chart.points[15]!.value, null);
  assert.equal(chart.pendingFrom, "2026-12-16");
  assert.equal(chart.lastMonth.length, 31);
  assert.equal(chart.lastMonth[29], 16.4);
  assert.equal(chart.lastMonth[30], null, "November has no 31st");
  assert.equal(chart.ceiling, 20, "the budget tops the axis when it is the largest");
  assert.equal(spendChart({ ...spend, budget: null }).ceiling, 20, "and last month's total when there is no budget");
  assert.equal(spendChart({ ...spend, budget: 50 }).ceiling, 50);
});

test("a cell with no room for every service folds the rest into one row that keeps the total", () => {
  const rows = spendRows({ services: [{ name: "A", amount: 5 }, { name: "B", amount: 3 }, { name: "C", amount: 1.1 }, { name: "D", amount: 0.2 }], otherServices: 0.05 });
  const folded = foldSpendRows(rows.slice(2));
  assert.deepEqual([folded.name, folded.amount, folded.other], ["Other services", 1.35, true]);
});

test("the last day of the month leaves nothing pending", () => {
  const full = { ...spend, fetchedAt: "2026-12-31T10:00:00.000Z", thisMonthDaily: Array.from({ length: 31 }, (_, index) => ({ day: index + 1, amount: index + 1 })) };
  assert.equal(spendChart(full).pendingFrom, null);
});

test("the services are rows, and the rest is one row in the console's words", () => {
  assert.deepEqual(spendRows(spend).map((row) => [row.name, row.amount, row.other]), [["Amazon Elastic Compute Cloud - Compute", 6.1, false], ["EC2 - Other", 1.65, false], ["Other services", 1.37, true]]);
  assert.equal(spendRows({ services: spend.services, otherServices: 0 }).length, 2, "no other row when nothing is left");
});

test("a day reads in UTC, as AWS bills it", () => {
  assert.equal(spendDay("2026-12-14"), "14 Dec");
  assert.equal(spendDay("not a day"), "—");
  assert.equal(spendIsEmpty({ monthToDate: 0, lastMonth: 0, services: [] }), true);
  assert.equal(spendIsEmpty({ monthToDate: 0, lastMonth: 3, services: [] }), false);
});

test("ready: one band of two cards, the figures and chart beside the services; the as-of date carries the caveat as a tooltip, not text", () => {
  const markup = render({ status: "ready", value: spend });
  assert.match(markup, /^<div class="c-grid c-grid-band" data-fit="" data-layout="grid">/);
  assert.equal(markup.match(/<section/g)?.length, 2);
  assert.match(markup, /<h2[^>]*>This month<\/h2>/);
  assert.match(markup, /<h2[^>]*>By service<\/h2>/);
  assert.match(markup, /data-tip="AWS reports spend up to a day late; figures are estimates\."[^>]*>Data to 14 Dec<\/span>/);
  assert.equal(markup.match(/up to a day late/g)?.length, 1, "said once, in the tooltip");
  assert.match(markup, /role="meter"/);
  assert.match(markup, /aria-valuetext="46%"/);
  assert.match(markup, /aria-roledescription="chart"/);
  assert.match(markup, /aria-label="This month, Running total, latest \$9\.12, peak \$9\.12"/);
  assert.match(markup, /c-chart-compare/);
  assert.match(markup, /c-chart-limit/);
  assert.match(markup, /c-chart-key c-chart-key-limit">Budget \$20</);
  assert.match(markup, /\$6\.10/);
  assert.match(markup, /data-tip="Amazon Elastic Compute Cloud - Compute"/, "a long name keeps its whole text as a tooltip");
  assert.match(markup, /Other services/);
});

test("loading: the same two cards with placeholders, announced as loading, and no words of data", () => {
  const markup = render({ status: "loading" });
  assert.equal(markup.match(/<section/g)?.length, 2);
  assert.match(markup, /aria-busy="true"/);
  assert.doesNotMatch(markup, /\d\.\d\d/);
  assert.match(markup, /c-skeleton/);
});

test("an error is the one card with its own state and Retry; a lock without Retry for a role that may not", () => {
  const failed = render({ status: "error", error: "Spend cannot be read now.", kind: "failed", retry });
  assert.equal(failed.match(/<section/g)?.length, 1);
  assert.match(failed, /role="alert"/);
  assert.match(failed, /data-action="home.spend.retry"/);
  const refused = render({ status: "error", error: "x", kind: "forbidden", retry });
  assert.doesNotMatch(refused, /data-action="home.spend.retry"/);
  assert.match(refused, /Your role cannot see spend/);
});

test("an account that has spent nothing shows one centred empty state", () => {
  const markup = render({ status: "ready", value: { ...spend, monthToDate: 0, lastMonth: 0, services: [], otherServices: 0, thisMonthDaily: [{ day: 1, amount: 0 }], lastMonthDaily: [] } });
  assert.equal(markup.match(/<section/g)?.length, 1);
  assert.match(markup, /data-layout="centred"/);
  assert.match(markup, /No spend yet/);
});

test("the Home draws the band last and still: only Notifications grows, and no band without the model", () => {
  const model: RootHomeModel = {
    status: "ready", running: [], games: [], hosts: null, hostCount: 0, attention: null, thisMonth: { status: "ready", value: spend },
    notifications: { status: "ready", value: [] },
    refresh: { id: "refresh", label: "Refresh", run: () => undefined },
  };
  const markup = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model }));
  assert.equal(markup.match(/data-layout="grow"/g)?.length, 1, "one Grow");
  assert.ok(markup.indexOf("Notifications") < markup.indexOf("This month"), "after the Grow");
  const without = renderToStaticMarkup(createElement(consoleSkin.RootHome, { model: { ...model, thisMonth: null } }));
  assert.doesNotMatch(without, /This month/);
});

test("the chart's second line and level: the foot names every line, the data table gains a column, and the readout says last month's value", () => {
  const points = [{ at: "2026-12-01", value: 1 }, { at: "2026-12-02", value: 3 }, { at: "2026-12-03", value: null }];
  const markup = renderToStaticMarkup(createElement(TimeSeriesChart, {
    label: "This month", range: "Running total", points, format: (value: number) => `$${value}`, time: (at: string) => at, ceiling: 10,
    compare: { label: "Last month", values: [2, 4, 6] }, limit: { label: "Budget 8", value: 8 }, pendingFrom: "2026-12-03",
  }));
  assert.equal(markup.match(/class="c-chart-compare"/g)?.length, 1);
  assert.equal(markup.match(/class="c-chart-limit"/g)?.length, 1);
  assert.match(markup, /<span class="c-chart-keys"><span class="c-chart-key c-chart-key-series">This month<\/span><span class="c-chart-key c-chart-key-compare">Last month<\/span><span class="c-chart-key c-chart-key-limit">Budget 8<\/span><\/span>/);
  const plain = renderToStaticMarkup(createElement(TimeSeriesChart, { label: "CPU", range: "6 hours", points, format: (value: number) => `${value}`, time: (at: string) => at }));
  assert.doesNotMatch(plain, /c-chart-keys|c-chart-compare|c-chart-limit/, "a chart with one line is as before");
});

test("the demo: a $20 budget, about $9 by mid-month, EC2 the largest, the same for the same day", () => {
  const mid = demoSpend(new Date("2026-12-15T10:00:00Z"));
  assert.deepEqual(mid, demoSpend(new Date("2026-12-15T10:00:00Z")), "deterministic");
  assert.equal(mid.currency, "USD");
  assert.equal(mid.budget, 20);
  assert.ok(mid.monthToDate > 8.5 && mid.monthToDate < 10, `about 9 dollars, got ${mid.monthToDate}`);
  assert.equal(mid.services[0]?.name, "Amazon Elastic Compute Cloud - Compute");
  assert.equal(mid.services.length, 10);
  assert.ok(mid.otherServices > 0);
  assert.equal(mid.thisMonthDaily.length, 15);
  assert.equal(mid.lastMonthDaily.length, 30);
  assert.equal(mid.asOf, "2026-12-14");
  assert.ok(mid.forecast !== null && mid.forecast > mid.monthToDate && mid.forecast < 22);
  const cents = (amount: number) => Math.round(amount * 100);
  assert.equal(cents(mid.services.reduce((sum, service) => sum + service.amount, mid.otherServices)), cents(mid.monthToDate), "the services add up to the month");
  assert.equal(demoSpend(new Date("2026-12-31T10:00:00Z")).forecast, null, "no forecast on the last day");
  assert.equal(demoSpend(new Date("2026-12-01T10:00:00Z")).asOf, null);
});

test("the demo's Owner holds cost.read, and the catalogue lists it in its own group", () => {
  assert.ok(demoSession.role?.permissions.includes("cost.read"));
  assert.ok(demoSession.capabilities.includes("spend"));
  const entry = PERMISSION_CATALOGUE.find((permission) => permission.id === "cost.read");
  assert.deepEqual([entry?.group, entry?.label, entry?.reserved], ["Deployment", "See spend", false]);
});
