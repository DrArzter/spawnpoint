import type { Spend } from "../../../../contract/spend.ts";
import { shapeSpend, type SpendSource } from "../../control-plane/spend.ts";
import type { SpendStore } from "../../control-plane/spend-store.ts";
import { type Response, response, errorResponse } from "./http.ts";

/** How long one read serves. Cost Explorer bills each request, so the deployment reads a few times a day (ADR-0124). */
export const SPEND_TTL_MS = 6 * 3_600_000;

/** After a failed read, how long before the next try. */
export const SPEND_RETRY_MS = 60_000;

/** What the spend needs, injected so that it depends on no cloud API. */
export type SpendDependencies = Readonly<{
  source: SpendSource;
  /** Where the last good figures are kept for every container; none keeps them in this container only. */
  store?: SpendStore;
  now: () => Date;
  ttlMs?: number;
  retryMs?: number;
  log?: Readonly<{ error: (message: string, cause?: unknown) => void }>;
}>;

export type SpendFeature = Readonly<{ spend: () => Promise<Response> }>;

/**
 * This month's spend. A request is answered from this container's copy, then
 * from the stored copy, and Cost Explorer is read only when the stored copy is
 * older than `ttlMs`; the new read is stored for every container. Concurrent
 * requests share one refresh. A read that fails serves the last good figures,
 * however old; with none, the answer is 503. Either way the next try waits
 * `retryMs`, so a failing read is not repeated on every request.
 */
export function spendFeature({ source, store, now, ttlMs = SPEND_TTL_MS, retryMs = SPEND_RETRY_MS, log = console }: SpendDependencies): SpendFeature {
  let last: Spend | null = null;
  let pending: Promise<Spend | null> | null = null;
  let retryAt = Number.NEGATIVE_INFINITY;
  const isFresh = (spend: Spend | null): spend is Spend => spend !== null && now().getTime() - Date.parse(spend.fetchedAt) < ttlMs;
  const keep = (spend: Spend | null): void => {
    if (spend !== null && (last === null || Date.parse(spend.fetchedAt) >= Date.parse(last.fetchedAt))) last = spend;
  };
  const refresh = async (): Promise<Spend | null> => {
    try {
      try {
        keep(await store?.load() ?? null);
      } catch (error) {
        log.error("spend: the stored figures could not be read", error);
      }
      if (isFresh(last)) return last;
      const at = now();
      const body: Spend = { ...shapeSpend(await source.read(at), at), fetchedAt: at.toISOString() };
      last = body;
      try {
        await store?.save(body);
      } catch (error) {
        log.error("spend: the figures could not be stored", error);
      }
    } catch (error) {
      retryAt = now().getTime() + retryMs;
      log.error(`spend: the read failed; ${last === null ? "there are no figures to serve" : "the last good figures stay"}`, error);
    } finally {
      pending = null;
    }
    return last;
  };
  return {
    async spend() {
      if (isFresh(last)) return response(200, last);
      let body: Spend | null = last;
      if (now().getTime() >= retryAt) {
        pending ??= refresh();
        body = await pending;
      }
      return body === null ? errorResponse(503, "spend_unavailable") : response(200, body);
    },
  };
}
