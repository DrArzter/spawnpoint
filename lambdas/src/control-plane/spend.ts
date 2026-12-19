// The `SpendSource` port (lambdas/src/handlers/api/README.md "Ports and wiring").
// This month's AWS spend (ADR-0124): the port that reads it and the pure
// shaping of what it returns. Amounts are counted in cents, so a sum of many
// small daily amounts does not drift.

import type { Spend, SpendPoint, SpendService } from "../../../contract/spend.ts";

/** One service's amount on one day, as the source reports it. */
export type SpendDayService = Readonly<{ service: string; amount: number }>;

/** One day (YYYY-MM-DD, UTC). `estimated` is true while AWS may still change it. A day with no cost has no services. */
export type SpendDay = Readonly<{ date: string; estimated: boolean; services: readonly SpendDayService[] }>;

/** What a source reads: the days of last month and this month, and the two figures that are not a sum of days. */
export type SpendReading = Readonly<{
  currency: string;
  days: readonly SpendDay[];
  /** AWS's forecast of what is spent from `forecastFrom` to the month's end; null when it gives none. */
  forecastRemaining: number | null;
  /** The day (YYYY-MM-DD, UTC) the forecast starts at. Days before it are summed from `days`. */
  forecastFrom: string;
  /** The budget's limit; null when there is no budget. */
  budget: number | null;
}>;

/** The port: reads the spend as of `now`. Its adapter is `aws-cost-explorer-spend.ts`. */
export type SpendSource = Readonly<{ read: (now: Date) => Promise<SpendReading> }>;

/** The shaped spend, before the feature says when it was read. */
export type SpendFigures = Omit<Spend, "fetchedAt">;

/** How many services are named; the rest are one sum. The card shows as many as its cell holds and folds the rest. */
export const TOP_SERVICES = 10;

const cents = (amount: number): number => Math.round(amount * 100);
const dollars = (amount: number): number => amount / 100;

/** The month `date` is in, and the one before it, as YYYY-MM. */
export function monthKeys(now: Date): Readonly<{ thisMonth: string; lastMonth: string; dayOfMonth: number; daysInLastMonth: number; daysInThisMonth: number }> {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const key = (date: Date) => date.toISOString().slice(0, 7);
  return {
    thisMonth: key(new Date(Date.UTC(year, month, 1))),
    lastMonth: key(new Date(Date.UTC(year, month - 1, 1))),
    dayOfMonth: now.getUTCDate(),
    daysInLastMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
    daysInThisMonth: new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  };
}

/** The running total of a month's days, one point for each of days 1 to `through`; a day with no cost adds nothing. */
export function runningTotal(days: readonly SpendDay[], month: string, through: number): readonly SpendPoint[] {
  const byDay = new Map<number, number>();
  for (const day of days) {
    if (!day.date.startsWith(`${month}-`)) continue;
    const total = day.services.reduce((sum, line) => sum + cents(line.amount), 0);
    byDay.set(Number(day.date.slice(8, 10)), total);
  }
  const points: SpendPoint[] = [];
  let sum = 0;
  for (let day = 1; day <= through; day += 1) {
    sum += byDay.get(day) ?? 0;
    points.push({ day, amount: dollars(sum) });
  }
  return points;
}

/** The services that cost most in `month`, largest first, and the sum of the rest. */
export function topServices(days: readonly SpendDay[], month: string, limit = TOP_SERVICES): Readonly<{ services: readonly SpendService[]; other: number }> {
  const byService = new Map<string, number>();
  for (const day of days) {
    if (!day.date.startsWith(`${month}-`)) continue;
    for (const line of day.services) byService.set(line.service, (byService.get(line.service) ?? 0) + cents(line.amount));
  }
  const ranked = [...byService].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = ranked.slice(0, limit);
  const other = ranked.slice(limit).reduce((sum, [, amount]) => sum + amount, 0);
  return { services: top.map(([name, amount]) => ({ name, amount: dollars(amount) })), other: dollars(other) };
}

/** The sum, in cents, of `month`'s days dated before `before`. */
function spentBefore(days: readonly SpendDay[], month: string, before: string): number {
  return days
    .filter((day) => day.date.startsWith(`${month}-`) && day.date < before)
    .reduce((sum, day) => sum + day.services.reduce((inner, line) => inner + cents(line.amount), 0), 0);
}

/** The newest day of `month` that AWS has settled, or null. */
function settledThrough(days: readonly SpendDay[], month: string): string | null {
  const settled = days.filter((day) => day.date.startsWith(`${month}-`) && !day.estimated).map((day) => day.date).sort((left, right) => left.localeCompare(right));
  return settled.at(-1) ?? null;
}

/** What the panel shows, from what the source read. */
export function shapeSpend(reading: SpendReading, now: Date): SpendFigures {
  const { thisMonth, lastMonth, dayOfMonth, daysInLastMonth } = monthKeys(now);
  const thisMonthDaily = runningTotal(reading.days, thisMonth, dayOfMonth);
  const lastMonthDaily = runningTotal(reading.days, lastMonth, daysInLastMonth);
  const monthToDate = thisMonthDaily.at(-1)?.amount ?? 0;
  const { services, other } = topServices(reading.days, thisMonth);
  return {
    currency: reading.currency,
    monthToDate,
    // The forecast covers its own first day, so that day's spend so far is left out of the sum: it is counted once.
    forecast: reading.forecastRemaining === null ? null : dollars(spentBefore(reading.days, thisMonth, reading.forecastFrom) + cents(reading.forecastRemaining)),
    lastMonth: lastMonthDaily.at(-1)?.amount ?? 0,
    budget: reading.budget,
    thisMonthDaily,
    lastMonthDaily,
    services,
    otherServices: other,
    asOf: settledThrough(reading.days, thisMonth),
  };
}
