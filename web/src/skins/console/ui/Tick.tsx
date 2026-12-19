import { useEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "../../../lib/cx";
import { MOTION, reducedMotion } from "./motion";

/*
 * The two motions that react to a value, not to a navigation: a number that
 * changed counts to its new value (A8), and a row that was not there before
 * arrives (A9). Neither runs on the first render of a view, and both are
 * instant under reduced motion.
 */

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** The number to show while `value` counts from its last value to the new one, and whether it is counting. */
export function useTick(value: number | null): Readonly<{ shown: number | null; ticking: boolean }> {
  const [shown, setShown] = useState(value);
  const [ticking, setTicking] = useState(false);
  const last = useRef(value);
  useEffect(() => {
    const from = last.current;
    last.current = value;
    if (from === value) return;
    if (from === null || value === null || reducedMotion()) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const length = MOTION["--c-d-tick"];
    let frame = 0;
    setTicking(true);
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / length);
      setShown(Math.round(from + (value - from) * easeOut(t)));
      if (t < 1) frame = requestAnimationFrame(step);
      else setTicking(false);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return { shown, ticking };
}

/** A count that ticks to a new value with a short lift in the accent (A8). `—` while unknown. */
export function Tick({ value, className }: Readonly<{ value: number | null; className?: string }>) {
  const { shown, ticking } = useTick(value);
  return <span className={cx("c-tick", ticking && "c-tick-moving", className)}>{shown ?? "—"}</span>;
}

/** How many times `value` changed since the first render; 0 until it does, and always 0 under reduced motion. */
export function useChanges(value: string): number {
  const last = useRef(value);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (!reducedMotion()) setTurn((count) => count + 1);
  }, [value]);
  return turn;
}

/**
 * A value in words (a release, a role) that changed while the view is open lifts once, as a count does (A8).
 * Nothing moves on the first render or while the value stays.
 */
export function Changed({ value, children, className }: Readonly<{ value: string; children: ReactNode; className?: string }>) {
  const turn = useChanges(value);
  return <span className={cx("c-changed", turn > 0 && "c-tick-moving", className)} key={turn}>{children}</span>;
}

/**
 * Which of `keys` arrived after the view's first render (A9). A key stays
 * marked until the keys change again: its rise plays once, when the class
 * arrives, and a row that stays marked does not play it twice. On the first
 * render nothing is new. While the keys are not `ready` (the list still loads) nothing is counted, so the rows a
 * first load brings are not arrivals.
 */
export function useArrivals(keys: readonly string[], ready = true): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const joined = keys.join("\n");
  useEffect(() => {
    if (!ready) return;
    if (seen.current === null) {
      seen.current = new Set(keys);
      return;
    }
    const known = seen.current;
    const arrived = keys.filter((key) => !known.has(key));
    for (const key of keys) known.add(key);
    setFresh(arrived.length === 0 || reducedMotion() ? new Set() : new Set(arrived));
  // The keys' text is the dependency; the array is new on every render.
  }, [joined, ready]);
  return fresh;
}

/** The class a newly arrived row wears. */
export const ARRIVED = "c-arrived";

/** A row's state for `useRested`: its key, the state's value, and whether the state is still on its way. */
export type Resting = Readonly<{ key: string; value: string; moving: boolean }>;

/**
 * Which rows came to rest after the view's first render (A29): the value changed and the row no longer moves, as when
 * a start ends in Online or a stop in Ready. A row that starts to move is unmarked, so its next rest plays again.
 * On the first render nothing has come to rest.
 */
export function useRested(rows: readonly Resting[]): ReadonlySet<string> {
  const seen = useRef<Map<string, string> | null>(null);
  const [atRest, setAtRest] = useState<ReadonlySet<string>>(new Set());
  const joined = rows.map((row) => `${row.key}\t${row.value}\t${row.moving}`).join("\n");
  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Map(rows.map((row) => [row.key, row.value]));
      return;
    }
    const known = seen.current;
    const rested = rows.filter((row) => !row.moving && known.has(row.key) && known.get(row.key) !== row.value).map((row) => row.key);
    for (const row of rows) known.set(row.key, row.value);
    setAtRest(rested.length === 0 || reducedMotion() ? new Set() : new Set(rested));
  // The rows' text is the dependency; the array is new on every render.
  }, [joined]);
  return atRest;
}

/** The class a row wears when its work has just ended. */
export const RESTED = "c-rested";
