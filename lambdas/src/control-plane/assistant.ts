/*
 * The assistant's settings and limits (ADR-0094, ADR-0096) and what a reply
 * costs. The table is a port, so the rules are tested without AWS.
 */

import type { AssistantModel } from "../../../contract/assistant.ts";

export type { AssistantModel };

/** Questions one identity may ask on one UTC day. */
export const ASSISTANT_DAILY_LIMIT = 20;

/** A model's list price, in dollars per million tokens. */
export type ModelPrice = Readonly<{ input: number; output: number }>;

/** What the deployment set: whether the assistant is on, its models, their prices and the monthly cap. */
export type AssistantConfig = Readonly<{
  enabled: boolean;
  modelIds: Readonly<Record<AssistantModel, string>>;
  prices: Readonly<Record<AssistantModel, ModelPrice>>;
  monthlyCapUsd: number;
}>;

export type ModelUsage = Readonly<{ inputTokens: number; outputTokens: number }>;

/**
 * What an answer cost, in millionths of a dollar. A token at one dollar per
 * million tokens costs one millionth, so the price multiplies the count.
 */
export function costMicroUsd(usage: ModelUsage, price: ModelPrice): number {
  return Math.ceil(usage.inputTokens * price.input + usage.outputTokens * price.output);
}

export const utcDay = (at: Date): string => at.toISOString().slice(0, 10);
export const utcMonth = (at: Date): string => at.toISOString().slice(0, 7);

export type AssistantBudget = Readonly<{
  /** Counts one message for the identity on the day; false when the day's limit is already reached. */
  claimDailyUse: (identityId: string, day: string, limit: number) => Promise<boolean>;
  /** What the month cost so far, in millionths of a dollar. */
  monthlySpend: (month: string) => Promise<number>;
  addSpend: (month: string, microUsd: number) => Promise<void>;
}>;

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function parsePrices(text: string | undefined): AssistantConfig["prices"] | null {
  try {
    const parsed = JSON.parse(text ?? "") as Record<string, Partial<Record<keyof ModelPrice, unknown>> | undefined>;
    const price = (model: AssistantModel): ModelPrice | null => {
      const input = positiveNumber(parsed[model]?.input);
      const output = positiveNumber(parsed[model]?.output);
      return input === null || output === null ? null : { input, output };
    };
    const haiku = price("haiku");
    const sonnet = price("sonnet");
    return haiku === null || sonnet === null ? null : { haiku, sonnet };
  } catch {
    return null;
  }
}

/**
 * The assistant's settings from the Lambda's environment. Anything missing or
 * malformed turns the assistant off, so a half-configured deployment never
 * spends money it has no cap for.
 */
export function assistantConfigFromEnv(env: Readonly<Record<string, string | undefined>>): AssistantConfig {
  const prices = parsePrices(env.ASSISTANT_PRICES);
  const cap = Number(env.ASSISTANT_MONTHLY_CAP_USD);
  const haiku = env.ASSISTANT_HAIKU_MODEL_ID ?? "";
  const sonnet = env.ASSISTANT_SONNET_MODEL_ID ?? "";
  const complete = prices !== null && Number.isFinite(cap) && cap > 0 && haiku !== "" && sonnet !== "";
  return {
    enabled: env.ASSISTANT_ENABLED === "true" && complete,
    modelIds: { haiku, sonnet },
    prices: prices ?? { haiku: { input: 0, output: 0 }, sonnet: { input: 0, output: 0 } },
    monthlyCapUsd: complete ? cap : 0,
  };
}
