import assert from "node:assert/strict";
import test from "node:test";

import { monthKeys, runningTotal, shapeSpend, topServices, type SpendDay, type SpendReading } from "../src/control-plane/spend.ts";

// The spend's shaping (ADR-0124), without AWS: the running totals, the largest
// services and the figures the card shows.

const day = (date: string, services: Record<string, number> = {}, estimated = false): SpendDay => ({
  date, estimated, services: Object.entries(services).map(([service, amount]) => ({ service, amount })),
});

const now = new Date("2026-12-11T09:30:00Z");

const reading = (over: Partial<SpendReading> = {}): SpendReading => ({
  currency: "USD",
  days: [
    day("2026-11-01", { EC2: 1.1 }), day("2026-11-02", { EC2: 1.2, S3: 0.05 }), day("2026-11-30", { EC2: 2 }),
    day("2026-12-01", { EC2: 1.1, S3: 0.1 }), day("2026-12-02", { EC2: 1.1 }), day("2026-12-03"), day("2026-12-10", { EC2: 0.7 }), day("2026-12-11", { EC2: 0.2 }, true),
  ],
  forecastRemaining: 9.5,
  forecastFrom: "2026-12-11",
  budget: 20,
  ...over,
});

test("a month's days are known from the date, in UTC", () => {
  assert.deepEqual(monthKeys(new Date("2027-01-31T23:59:59Z")), { thisMonth: "2027-01", lastMonth: "2026-12", dayOfMonth: 31, daysInLastMonth: 31, daysInThisMonth: 31 });
  assert.equal(monthKeys(new Date("2026-03-01T00:00:00Z")).daysInLastMonth, 28);
  assert.equal(monthKeys(new Date("2028-03-01T00:00:00Z")).daysInLastMonth, 29, "a leap year");
});

test("the running total has one point for each day, and a day with no cost adds nothing", () => {
  const points = runningTotal(reading().days, "2026-12", 4);
  assert.deepEqual(points, [{ day: 1, amount: 1.2 }, { day: 2, amount: 2.3 }, { day: 3, amount: 2.3 }, { day: 4, amount: 2.3 }]);
});

test("many small amounts add up in cents, without drift", () => {
  const days = Array.from({ length: 30 }, (_, index) => day(`2026-12-${String(index + 1).padStart(2, "0")}`, { EC2: 0.1, S3: 0.2 }));
  assert.equal(runningTotal(days, "2026-12", 30).at(-1)?.amount, 9);
});

test("the largest services come first, the rest are one sum, and a service that cost nothing is left out", () => {
  const days = [day("2026-12-01", { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0.5, G: 0.25, Free: 0, Refunded: -1 }), day("2026-11-30", { Old: 100 })];
  const { services, other } = topServices(days, "2026-12", 5);
  assert.deepEqual(services.map((service) => service.name), ["A", "B", "C", "D", "E"]);
  assert.equal(other, 0.75);
  assert.deepEqual(topServices(days, "2026-12", 20).services.map((service) => service.name), ["A", "B", "C", "D", "E", "F", "G"]);
  assert.equal(topServices(days, "2026-12", 20).other, 0);
});

test("equal services keep a fixed order", () => {
  const { services } = topServices([day("2026-12-01", { B: 1, A: 1 })], "2026-12");
  assert.deepEqual(services.map((service) => service.name), ["A", "B"]);
});

test("the figures: month to date, forecast at month end, last month, budget and the settled day", () => {
  const figures = shapeSpend(reading(), now);
  assert.equal(figures.currency, "USD");
  assert.equal(figures.monthToDate, 3.2);
  assert.equal(figures.forecast, 12.5, "the days before today plus the forecast from today: today is counted once");
  assert.equal(figures.lastMonth, 4.35);
  assert.equal(figures.budget, 20);
  assert.equal(figures.thisMonthDaily.length, 11, "this month up to today");
  assert.equal(figures.thisMonthDaily.at(-1)?.amount, 3.2);
  assert.equal(figures.lastMonthDaily.length, 30, "the whole of last month");
  assert.equal(figures.asOf, "2026-12-10", "today's figures are still an estimate");
  assert.deepEqual(figures.services, [{ name: "EC2", amount: 3.1 }, { name: "S3", amount: 0.1 }]);
  assert.equal(figures.otherServices, 0);
});

test("no forecast and no budget stay null, and a month with no cost is zero", () => {
  const figures = shapeSpend({ currency: "GBP", days: [], forecastRemaining: null, forecastFrom: "2026-12-11", budget: null }, now);
  assert.equal(figures.forecast, null);
  assert.equal(figures.budget, null);
  assert.equal(figures.monthToDate, 0);
  assert.equal(figures.lastMonth, 0);
  assert.equal(figures.asOf, null);
  assert.equal(figures.currency, "GBP");
  assert.deepEqual(figures.services, []);
});

test("the first of January reads December as last month", () => {
  const figures = shapeSpend(reading({ days: [day("2026-12-31", { EC2: 3 }), day("2027-01-01", { EC2: 1 })] }), new Date("2027-01-01T05:00:00Z"));
  assert.equal(figures.lastMonth, 3);
  assert.equal(figures.monthToDate, 1);
  assert.equal(figures.lastMonthDaily.length, 31);
  assert.equal(figures.thisMonthDaily.length, 1);
});

test("the forecast counts today once, by the forecast", () => {
  const figures = shapeSpend(reading({ days: [day("2026-12-09", { EC2: 4 }), day("2026-12-10", { EC2: 6 }), day("2026-12-11", { EC2: 3 }, true)], forecastRemaining: 8 }), now);
  assert.equal(figures.monthToDate, 13);
  assert.equal(figures.forecast, 18, "10 settled + 8 from today, not 13 + 8");
});
