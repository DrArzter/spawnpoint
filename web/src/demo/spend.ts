import type { Spend, SpendPoint } from "../api/contract";

// The demo's account spend: a small deployment with a USD 20 budget, one warm host
// and a few cheap services. Every figure is a function of the date, so a reload
// shows the same card and a test can name the day it asks about.

const SERVICES = [
  { name: "Amazon Elastic Compute Cloud - Compute", daily: (day: number) => 0.27 + 0.04 * (day % 4) },
  { name: "EC2 - Other", daily: () => 0.11 },
  { name: "Amazon Simple Storage Service", daily: (day: number) => 0.03 + 0.002 * (day % 5) },
  { name: "AWS Key Management Service", daily: () => 0.033 },
  { name: "Amazon CloudWatch", daily: (day: number) => 0.02 + 0.003 * (day % 3) },
  { name: "Amazon Route 53", daily: (day: number) => (day === 1 ? 0.5 : 0.004) },
  { name: "AWS Lambda", daily: () => 0.007 },
  { name: "Amazon DynamoDB", daily: () => 0.012 },
  { name: "AWS Systems Manager", daily: (day: number) => 0.004 + 0.001 * (day % 2) },
  { name: "Amazon API Gateway", daily: () => 0.003 },
  { name: "AWS Secrets Manager", daily: () => 0.013 },
  { name: "Amazon Simple Notification Service", daily: () => 0.001 },
  { name: "AWS Cost Explorer", daily: (day: number) => (day % 3 === 0 ? 0.02 : 0) },
] as const;

/** Last month ran a little hotter: a session that stayed up for a long weekend. */
const LAST_MONTH_FACTOR = 1.13;

const cents = (amount: number) => Math.round(amount * 100);

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** The cost of each service on each of `days` days of a month, in cents. */
function month(days: number, factor: number): readonly (readonly number[])[] {
  return Array.from({ length: days }, (_, at) => SERVICES.map((service) => cents(service.daily(at + 1) * factor)));
}

function running(daily: readonly (readonly number[])[], through: number): readonly SpendPoint[] {
  let sum = 0;
  return daily.slice(0, through).map((day, at) => {
    sum += day.reduce((total, amount) => total + amount, 0);
    return { day: at + 1, amount: sum / 100 };
  });
}

/** The spend as the API would answer on `now`. */
export function demoSpend(now: Date = new Date()): Spend {
  const year = now.getUTCFullYear();
  const index = now.getUTCMonth();
  const today = now.getUTCDate();
  const length = daysIn(year, index);
  const lastLength = daysIn(year, index - 1);
  const thisMonth = month(length, 1);
  const thisMonthDaily = running(thisMonth, today);
  const lastMonthDaily = running(month(lastLength, LAST_MONTH_FACTOR), lastLength);
  const perService = SERVICES.map((service, at) => ({ name: service.name, amount: thisMonth.slice(0, today).reduce((total, day) => total + day[at]!, 0) }));
  const ranked = [...perService].sort((a, b) => b.amount - a.amount);
  const monthToDate = thisMonthDaily.at(-1)?.amount ?? 0;
  const remaining = thisMonth.slice(today).reduce((total, day) => total + day.reduce((sum, amount) => sum + amount, 0), 0);
  const yesterday = new Date(Date.UTC(year, index, today - 1));
  return {
    currency: "USD",
    monthToDate,
    forecast: today >= length ? null : (cents(monthToDate) + remaining) / 100,
    lastMonth: lastMonthDaily.at(-1)?.amount ?? 0,
    budget: 20,
    thisMonthDaily,
    lastMonthDaily,
    services: ranked.slice(0, 10).map((service) => ({ name: service.name, amount: service.amount / 100 })),
    otherServices: ranked.slice(10).reduce((total, service) => total + service.amount, 0) / 100,
    asOf: today > 1 ? yesterday.toISOString().slice(0, 10) : null,
    fetchedAt: now.toISOString(),
  };
}
