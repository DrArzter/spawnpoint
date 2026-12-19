import type { CSSProperties } from "react";

import { operationShare, useSecondClock } from "../../../core/operation-progress";

/** The work that holds a row: when it started, what it usually takes, and whether it empties (a stop) or fills. */
export type RowWork = Readonly<{ since: string; expectedSeconds?: number; drains?: boolean }>;

/** A running operation as a row's work; a stop drains, as the hero's rule does. */
export function rowWork(operation: Readonly<{ type: string; startedAt: string; expectedSeconds?: number }> | null | undefined): RowWork | null {
  if (!operation) return null;
  return { since: operation.startedAt, expectedSeconds: operation.expectedSeconds, drains: operation.type === "stop" };
}

/**
 * A row's running operation as a rule along the row's bottom edge (A28): it fills towards the expected time, and a
 * stop drains it. The row's status says the work in words, so the rule is hidden from assistive technology. `Table`,
 * `TrackList` and `ListItemWorld` draw it for the row that names it; a row never builds its own.
 */
export function RowProgress({ work }: Readonly<{ work: RowWork }>) {
  const now = useSecondClock(true);
  const share = operationShare(work.since, work.expectedSeconds, now);
  return <span aria-hidden="true" className="c-row-progress" style={{ "--c-row-fill": work.drains ? 1 - share : share } as CSSProperties} />;
}
