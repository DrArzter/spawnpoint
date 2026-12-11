import type { Spend } from "../api/contract";
import type { Detail } from "./models";
import { intlLocale, t } from "../i18n";
import { decimalCeiling } from "../lib/metrics";

// How the root Home's This month card reads the API's spend (ADR-0124): money in the
// console's locale and the account's currency, the budget used, the series its chart
// draws, and the services as rows. Pure, so both the card and its tests use it as is.

const formats = new Map<string, Intl.NumberFormat>();

function format(currency: string, fraction: "cents" | "whole"): Intl.NumberFormat {
  const key = `${intlLocale()}:${currency}:${fraction}`;
  let cached = formats.get(key);
  if (!cached) {
    const digits = fraction === "cents" ? 2 : 0;
    try {
      cached = new Intl.NumberFormat(intlLocale(), { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits });
    } catch {
      // A code Intl does not know: the plain number, never a thrown render.
      cached = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    formats.set(key, cached);
  }
  return cached;
}

/** An amount in the account's currency, to the cent: "$9.12". */
export function money(amount: number, currency: string): string {
  return format(currency, "cents").format(amount);
}

/** An amount for an axis: whole when it is whole, else to the cent: "$20", "$2.50". */
export function moneyTick(amount: number, currency: string): string {
  return format(currency, Number.isInteger(amount) ? "whole" : "cents").format(amount);
}

/** What share of the budget this month has spent, whole percent, or null with no budget. It may pass 100; the Meter holds its bar at 100. */
export function budgetUsed(spend: Pick<Spend, "monthToDate" | "budget">): number | null {
  return spend.budget === null || spend.budget <= 0 ? null : Math.round((spend.monthToDate / spend.budget) * 100);
}

/** The day of the month (UTC) as a short date: "10 Dec". AWS bills by UTC day, so the zone is not the browser's. */
export function spendDay(at: string): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? "—" : new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", timeZone: "UTC" }).format(time);
}

export type SpendChart = Readonly<{
  /** One point for each day of this month; a day not reached yet has no value. */
  points: readonly Readonly<{ at: string; value: number | null }>[];
  /** Last month's running total for the same days; null past its last day. */
  lastMonth: readonly (number | null)[];
  budget: number | null;
  /** The top of the y axis: the largest of the three, rounded up to a round step. */
  ceiling: number;
  /** The first day not reached yet, or null when the month is over. */
  pendingFrom: string | null;
}>;

/** The two running totals on one axis of this month's days (day 1 to the month's last), with the budget as the line they are measured against. */
export function spendChart(spend: Spend): SpendChart {
  const month = new Date(spend.fetchedAt);
  const year = Number.isNaN(month.getTime()) ? new Date().getUTCFullYear() : month.getUTCFullYear();
  const index = Number.isNaN(month.getTime()) ? new Date().getUTCMonth() : month.getUTCMonth();
  const days = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const iso = (day: number) => new Date(Date.UTC(year, index, day)).toISOString().slice(0, 10);
  const points = Array.from({ length: days }, (_, at) => ({ at: iso(at + 1), value: spend.thisMonthDaily[at]?.amount ?? null }));
  const lastMonth = Array.from({ length: days }, (_, at) => spend.lastMonthDaily[at]?.amount ?? null);
  const peak = Math.max(0, spend.budget ?? 0, ...points.map((point) => point.value ?? 0), ...lastMonth.map((value) => value ?? 0));
  const reached = spend.thisMonthDaily.length;
  return { points, lastMonth, budget: spend.budget, ceiling: decimalCeiling(peak), pendingFrom: reached < days ? iso(reached + 1) : null };
}

export type SpendRow = Readonly<{ id: string; name: string; amount: number; other: boolean }>;

/** The services as rows: the largest first and, when there are more, the rest as one row named in the console's words. */
export function spendRows(spend: Pick<Spend, "services" | "otherServices">): readonly SpendRow[] {
  return [
    ...spend.services.map((service) => ({ id: `service:${service.name}`, name: service.name, amount: service.amount, other: false })),
    ...(spend.otherServices > 0 ? [{ id: "other", name: t("spend.other"), amount: spend.otherServices, other: true }] : []),
  ];
}

/** The rows a cell had no room for, as the one row named in the console's words: their sum, with the services the API already folded. */
export function foldSpendRows(rest: readonly SpendRow[]): SpendRow {
  const cents = rest.reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
  return { id: "other", name: t("spend.other"), amount: cents / 100, other: true };
}

/** Whether the account has spent anything this month or last: a card with neither has nothing to draw. */
export function spendIsEmpty(spend: Pick<Spend, "monthToDate" | "lastMonth" | "services">): boolean {
  return spend.monthToDate === 0 && spend.lastMonth === 0 && spend.services.length === 0;
}

/** The card's four figures as facts: spent so far, forecast, last month, and the budget with the share of it used. A figure AWS gave none for is absent, never zero. */
export function spendDetails(spend: Spend): readonly Detail[] {
  const used = budgetUsed(spend);
  return [
    { label: t("spend.monthToDate"), value: { type: "text", text: money(spend.monthToDate, spend.currency), mono: true } },
    {
      label: t("spend.forecast"),
      value: spend.forecast === null ? { type: "absent", text: "—" } : { type: "text", text: money(spend.forecast, spend.currency), mono: true },
      ...(spend.forecast === null ? {} : { explain: t("spend.forecastHint") }),
    },
    { label: t("spend.lastMonth"), value: { type: "text", text: money(spend.lastMonth, spend.currency), mono: true } },
    {
      label: t("spend.budget"),
      value: used === null ? { type: "absent", text: "—" } : { type: "meter", label: t("spend.budgetUsed"), value: used },
      ...(spend.budget === null ? {} : { hint: t("spend.budgetOf", { budget: money(spend.budget, spend.currency) }) }),
    },
  ];
}

/** The same facts while they load: four labels, each with a placeholder value, so the card keeps its height. */
export function spendDetailsLoading(): readonly Detail[] {
  return [t("spend.monthToDate"), t("spend.forecast"), t("spend.lastMonth"), t("spend.budget")].map((label) => ({ label, value: { type: "loading" } }));
}
