// What GET /spend sends: this month's AWS spend for the account (ADR-0124).
// Amounts are in `currency`, rounded to cents, before credits and refunds.

/** One day of a running total: the day of the month (1 to 31) and what the month had spent by its end. */
export type SpendPoint = Readonly<{ day: number; amount: number }>;

export type SpendService = Readonly<{ name: string; amount: number }>;

export type Spend = Readonly<{
  currency: string;
  monthToDate: number;
  /** The month's total at its end, as AWS forecasts it; null when AWS gives none (a new account, the last day of the month). */
  forecast: number | null;
  lastMonth: number;
  /** The monthly budget's limit; null when no budget is set or it cannot be read. */
  budget: number | null;
  /** The running total by day: this month up to the day AWS data reaches, and the whole of last month. */
  thisMonthDaily: readonly SpendPoint[];
  lastMonthDaily: readonly SpendPoint[];
  /** The services that cost most this month, largest first, and the sum of the rest. */
  services: readonly SpendService[];
  otherServices: number;
  /** The newest day (YYYY-MM-DD, UTC) whose figures AWS has settled; null when none yet. */
  asOf: string | null;
  /** When the API read the figures from AWS (ISO 8601). */
  fetchedAt: string;
}>;
