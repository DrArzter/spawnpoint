// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { useEffect, useRef } from "react";

import type { StatusDescriptor, StatusKind } from "../../../core/status";
import { cx } from "../../../lib/cx";

export type StatusTone = "ok" | "warn" | "err" | "busy" | "off";

/** Each kind has its own drawn shape, so colour is never the only signal (ADR-0115). */
export type MarkShape = "fill" | "hollow" | "held" | "bar" | "spin" | "half" | "slash" | "dashed" | "diamond" | "triangle" | "gem" | "dot";

const looks: Readonly<Record<StatusKind, Readonly<{ tone: StatusTone; shape: MarkShape }>>> = {
  ok: { tone: "ok", shape: "fill" },
  // A stopped world that can start: ready, but not running, so not the ok tone of Online.
  ready: { tone: "off", shape: "hollow" },
  // Ready but its host is held by another world: a hollow square barred across.
  held: { tone: "off", shape: "held" },
  progress: { tone: "busy", shape: "spin" },
  pending: { tone: "busy", shape: "half" },
  off: { tone: "off", shape: "bar" },
  archived: { tone: "off", shape: "slash" },
  absent: { tone: "off", shape: "dashed" },
  unknown: { tone: "warn", shape: "diamond" },
  warning: { tone: "warn", shape: "triangle" },
  error: { tone: "err", shape: "gem" },
  info: { tone: "busy", shape: "dot" },
};

export function statusTone(kind: StatusKind): StatusTone {
  return looks[kind].tone;
}

/**
 * The tone a row's words take for its state where no mark says it (Needs attention's reason, a notification): only a
 * warning or an error is toned; a calm state stays in the plain ink, so the toned words stand out.
 */
export function wordTone(kind: StatusKind): string | undefined {
  const tone = statusTone(kind);
  return tone === "warn" || tone === "err" ? `c-tone-${tone}` : undefined;
}

export function markShape(kind: StatusKind): MarkShape {
  return looks[kind].shape;
}

/** The state's mark alone, drawn in CSS; its word is always beside it or in the owner's accessible name. */
export function StatusMark({ kind }: Readonly<{ kind: StatusKind }>) {
  return <span aria-hidden="true" className={cx("c-mark", `c-mark-${looks[kind].shape}`)} />;
}

// Whether this status differs from what the same mark showed last render (A7).
function useChanged(status: StatusDescriptor): boolean {
  const last = useRef(status);
  const changed = last.current.kind !== status.kind || last.current.label !== status.label;
  useEffect(() => { last.current = status; });
  return changed;
}

/**
 * A state as a mark and its word in the state's tone; never colour alone. A state with a reason says it once, as
 * its tooltip and its accessible text; `reasonId` lets a refused control point to it instead of repeating it.
 */
export function Status({ status, className, reasonId }: Readonly<{ status: StatusDescriptor; className?: string; reasonId?: string }>) {
  const changed = useChanged(status);
  const tone = statusTone(status.kind);
  return (
    <span className={cx("c-status", `c-tone-${tone}`, className)} data-status={status.kind} data-tip={status.reason} tabIndex={status.reason ? 0 : undefined /* NOSONAR focusable tooltip trigger */}>
      <span className={cx("c-status-mark", changed && "c-status-changed")} key={`${status.kind}:${status.label}`}>
        <StatusMark kind={status.kind} />
        <span className="c-status-label">{status.label}</span>
      </span>
      {status.reason && <span className="c-sr" id={reasonId}>, {status.reason}</span>}
    </span>
  );
}
