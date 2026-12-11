import { useReducer, useRef } from "react";

import { reducedMotion } from "./motion";

export type Staying<T> = Readonly<{ item: T; leaving: boolean }>;
export type Leaving<T> = ReadonlyMap<string, Readonly<{ item: T; index: number }>>;

/**
 * The items leaving after `previous` became `items`: those that dropped out
 * join, at the place they held; those that came back leave the set. `added`
 * says whether one joined, so the caller can start its collapse.
 */
export function nextLeaving<T>(leaving: Leaving<T>, previous: readonly T[], items: readonly T[], keyOf: (item: T) => string): Readonly<{ leaving: Leaving<T>; added: boolean }> {
  const keys = new Set(items.map(keyOf));
  const next = new Map(leaving);
  let added = false;
  previous.forEach((item, index) => {
    const key = keyOf(item);
    if (!keys.has(key) && !next.has(key)) { next.set(key, { item, index }); added = true; }
  });
  for (const key of keys) next.delete(key);
  return { leaving: next, added };
}

/** The stack as drawn: the current items, with each leaving one back at its place. */
export function stackOf<T>(items: readonly T[], leaving: Leaving<T>): Staying<T>[] {
  const out: Staying<T>[] = items.map((item) => ({ item, leaving: false }));
  for (const { item, index } of [...leaving.values()].sort((a, b) => a.index - b.index)) {
    out.splice(Math.min(index, out.length), 0, { item, leaving: true });
  }
  return out;
}

/** The collapse that `.c-leaving` runs (notify.css); no other animation's end lets an item go. */
export const COLLAPSE = "c-collapse";

/** The end of an animation on a leaving element: only its own collapse counts, not a child's or another motion. */
type Ended = Readonly<{ target: EventTarget | null; currentTarget: EventTarget | null; animationName: string }>;

export type Drawn<T> = Staying<T> & Readonly<{
  /** For a leaving item: hand it the element's animationend; it goes when its collapse does. */
  gone?: (event: Ended) => void;
}>;

/**
 * A stack whose items collapse out (A10) instead of vanishing in one frame: an
 * item that leaves the list stays in its place, marked `leaving`, until its own
 * collapse ends, so the rest of the stack closes up over it. Under reduced
 * motion there is no collapse, and it goes at once.
 */
export function useLeaving<T>(items: readonly T[], keyOf: (item: T) => string): readonly Drawn<T>[] {
  const leaving = useRef<Leaving<T>>(new Map());
  const previous = useRef<readonly T[]>(items);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  if (previous.current !== items) {
    const next = nextLeaving(leaving.current, previous.current, items, keyOf);
    leaving.current = reducedMotion() ? new Map() : next.leaving;
    previous.current = items;
  }
  const gone = (key: string) => (event: Ended) => {
    if (event.target !== event.currentTarget || event.animationName !== COLLAPSE || !leaving.current.has(key)) return;
    const next = new Map(leaving.current);
    next.delete(key);
    leaving.current = next;
    redraw();
  };
  return stackOf(items, leaving.current).map((each) => (each.leaving ? { ...each, gone: gone(keyOf(each.item)) } : each));
}

/** Holds a leaving element's height in --c-leave-h, so its collapse starts from where it stands. */
export function holdHeight(element: HTMLElement | null): void {
  element?.style.setProperty("--c-leave-h", `${element.offsetHeight}px`);
}
