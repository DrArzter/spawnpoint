import { BudgetsClient, DescribeBudgetCommand } from "@aws-sdk/client-budgets";
import { CostExplorerClient, GetCostAndUsageCommand, GetCostForecastCommand, type Expression, type ResultByTime } from "@aws-sdk/client-cost-explorer";

import { monthKeys, type SpendDay, type SpendReading, type SpendSource } from "./spend.ts";

// Cost Explorer and Budgets answer from one region, whatever region the stack is in.
const BILLING_REGION = "us-east-1";

// The budget measures cost before credits and refunds (infra/terraform-guardrails), so the figures here do too.
const BEFORE_CREDITS: Expression = { Not: { Dimensions: { Key: "RECORD_TYPE", Values: ["Credit", "Refund"] } } };

export type SpendConfig = Readonly<{
  /** The budget to read the limit of; null reads none. */
  budgetName: string | null;
  accountId: string | null;
}>;

type Clients = Readonly<{ costExplorer: Pick<CostExplorerClient, "send">; budgets: Pick<BudgetsClient, "send"> }>;

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);
const errorName = (error: unknown): string | undefined => (error as { name?: string } | null)?.name;

/** This and last month's spend from Cost Explorer, and the budget's limit from Budgets (ADR-0124). */
export function awsCostExplorerSpend({ costExplorer, budgets }: Clients, config: SpendConfig, warn: (message: string, cause?: unknown) => void = console.warn): SpendSource {
  // One daily read from the start of last month to the end of today, by service: the days of both months in one request.
  async function readDays(now: Date): Promise<Readonly<{ days: readonly SpendDay[]; currency: string }>> {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    const days = new Map<string, { estimated: boolean; services: Map<string, number> }>();
    let currency = "USD";
    let NextPageToken: string | undefined;
    do {
      const page = await costExplorer.send(new GetCostAndUsageCommand({ // NOSONAR each page's token comes from the page before
        TimePeriod: { Start: isoDay(start), End: isoDay(end) },
        Granularity: "DAILY",
        Metrics: ["UnblendedCost"],
        GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        Filter: BEFORE_CREDITS,
        NextPageToken,
      }));
      for (const result of page.ResultsByTime ?? []) currency = collect(days, result) ?? currency;
      NextPageToken = page.NextPageToken;
    } while (NextPageToken);
    return { days: [...days].map(([date, day]) => ({ date, estimated: day.estimated, services: [...day.services].map(([service, amount]) => ({ service, amount })) })), currency };
  }

  // What is spent from today to the month's end, today's whole day included: the sum of the days before today
  // plus this is the month's forecast, with today counted once. AWS accepts no start after today, and the
  // day after the newest settled day is never later than today, so the start is today. AWS refuses a period
  // shorter than a day, so the last day has none.
  async function readForecast(now: Date): Promise<number | null> {
    const { dayOfMonth, daysInThisMonth } = monthKeys(now);
    if (dayOfMonth >= daysInThisMonth) return null;
    try {
      const forecast = await costExplorer.send(new GetCostForecastCommand({
        TimePeriod: { Start: isoDay(now), End: isoDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))) },
        Metric: "UNBLENDED_COST",
        Granularity: "MONTHLY",
        Filter: BEFORE_CREDITS,
      }));
      const amount = Number(forecast.Total?.Amount);
      return Number.isFinite(amount) ? amount : null;
    } catch (error) {
      // A new account has too little history to forecast from; that is no failure. Any other refusal costs the forecast only.
      if (errorName(error) !== "DataUnavailableException") warn("spend: the forecast could not be read", error);
      return null;
    }
  }

  async function readBudget(): Promise<number | null> {
    if (config.budgetName === null || config.accountId === null) return null;
    try {
      const { Budget } = await budgets.send(new DescribeBudgetCommand({ AccountId: config.accountId, BudgetName: config.budgetName }));
      const limit = Number(Budget?.BudgetLimit?.Amount);
      return Number.isFinite(limit) ? limit : null;
    } catch (error) {
      if (errorName(error) === "NotFoundException") return null;
      throw error;
    }
  }

  return {
    async read(now): Promise<SpendReading> {
      const [{ days, currency }, forecastRemaining, budget] = await Promise.all([readDays(now), readForecast(now), readBudget()]);
      return { currency, days, forecastRemaining, forecastFrom: isoDay(now), budget };
    },
  };
}

/** Adds one day's groups to the days read so far; returns the currency it saw. A day may arrive in more than one page. */
function collect(days: Map<string, { estimated: boolean; services: Map<string, number> }>, result: ResultByTime): string | undefined {
  const date = result.TimePeriod?.Start;
  if (date === undefined) return undefined;
  const day = days.get(date) ?? { estimated: false, services: new Map<string, number>() };
  day.estimated = day.estimated || result.Estimated === true;
  let currency: string | undefined;
  for (const group of result.Groups ?? []) {
    const metric = group.Metrics?.UnblendedCost;
    const amount = Number(metric?.Amount);
    if (!Number.isFinite(amount)) continue;
    currency = metric?.Unit ?? currency;
    const service = group.Keys?.[0] ?? "Other";
    day.services.set(service, (day.services.get(service) ?? 0) + amount);
  }
  days.set(date, day);
  return currency;
}

function configFromEnv(env: NodeJS.ProcessEnv): SpendConfig {
  const name = env.SPEND_BUDGET_NAME?.trim();
  const account = env.SPEND_ACCOUNT_ID?.trim();
  return { budgetName: name ? name : null, accountId: account ? account : null };
}

export const awsSpend: SpendSource = awsCostExplorerSpend(
  { costExplorer: new CostExplorerClient({ region: BILLING_REGION }), budgets: new BudgetsClient({ region: BILLING_REGION }) },
  configFromEnv(process.env),
);
