import type { Spend } from "../../../../contract/spend.ts";
import { shapeSpend, type SpendSource } from "../../control-plane/spend.ts";
import { type Response, response, errorResponse } from "./http.ts";

/** How long one read serves. Cost Explorer bills each request, so a container reads a few times a day (ADR-0124). */
export const SPEND_TTL_MS = 6 * 3_600_000;

/** After a failed read, how long before the next try. */
export const SPEND_RETRY_MS = 60_000;

/** What the spend needs, injected so that it depends on no cloud API. */
export type SpendDependencies = Readonly<{
  source: SpendSource;
  now: () => Date;
  ttlMs?: number;
  retryMs?: number;
  log?: Readonly<{ error: (message: string, cause?: unknown) => void }>;
}>;

export type SpendFeature = Readonly<{ spend: () => Promise<Response> }>;

/**
 * This month's spend, read through the port at most once per `ttlMs` in a
 * container. Concurrent requests share one read. A read that fails serves the
 * last good figures, however old; with none, the answer is 503. Either way the
 * next try waits `retryMs`, so a failing read is not repeated on every request.
 */
export function spendFeature({ source, now, ttlMs = SPEND_TTL_MS, retryMs = SPEND_RETRY_MS, log = console }: SpendDependencies): SpendFeature {
  let last: Readonly<{ body: Spend; readAt: number }> | null = null;
  let pending: Promise<Spend | null> | null = null;
  let retryAt = Number.NEGATIVE_INFINITY;
  const refresh = async (): Promise<Spend | null> => {
    try {
      const at = now();
      const body: Spend = { ...shapeSpend(await source.read(at), at), fetchedAt: at.toISOString() };
      last = { body, readAt: at.getTime() };
    } catch (error) {
      retryAt = now().getTime() + retryMs;
      log.error(`spend: the read failed; ${last === null ? "there are no figures to serve" : "the last good figures stay"}`, error);
    } finally {
      pending = null;
    }
    return last?.body ?? null;
  };
  return {
    async spend() {
      const fresh = last !== null && now().getTime() - last.readAt < ttlMs;
      if (fresh && last !== null) return response(200, last.body);
      const body = now().getTime() < retryAt ? last?.body ?? null : await (pending ??= refresh());
      return body === null ? errorResponse(503, "spend_unavailable") : response(200, body);
    },
  };
}
