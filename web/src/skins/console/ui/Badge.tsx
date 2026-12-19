import { useEffect, useRef, useState } from "react";

import { cx } from "../../../lib/cx";

/** What a badge draws after `count` replaced `previous`: nothing, a change (it lands again) or its leaving. */
export function badgeMotion(previous: number, count: number): "none" | "changed" | "leaving" {
  if (previous === count) return "none";
  return count > 0 ? "changed" : "leaving";
}

/** The count as a badge reads it: capped, so it never grows past its glyph. */
export function badgeText(count: number, max = 99): string {
  return count > max ? `${max}+` : String(count);
}

/**
 * The count on a frame glyph: the rail's access requests, the bell's unread
 * entries. It shows only above zero. A count that changes while the frame is
 * open lands again (A23); one that reaches zero shrinks away instead of
 * vanishing. `onRise` runs when the count went up, so the glyph under it can
 * answer. `label` is the spoken text; without it the badge is decoration and
 * its control says the count.
 */
export function Badge({ count, label, tone, onRise }: Readonly<{ count: number; label?: string; tone?: "band"; onRise?: () => void }>) {
  const previous = useRef(count);
  // The last count above zero, kept while the badge leaves.
  const [kept, setKept] = useState(count);
  const [motion, setMotion] = useState<"none" | "changed" | "leaving">("none");
  const [turn, setTurn] = useState(0);
  const rise = useRef(onRise);
  rise.current = onRise;
  useEffect(() => {
    const from = previous.current;
    previous.current = count;
    const next = badgeMotion(from, count);
    if (next === "none") return;
    if (count > 0) setKept(count);
    setMotion(next);
    setTurn((value) => value + 1);
    if (count > from) rise.current?.();
  }, [count]);
  if (count <= 0 && motion !== "leaving") return null;
  return (
    <span
      aria-hidden={label === undefined || count <= 0 ? true : undefined}
      aria-label={count > 0 ? label : undefined}
      className={cx("c-badge", tone === "band" && "c-badge-band", motion === "changed" && "c-badge-changed", motion === "leaving" && "c-badge-leaving")}
      data-layer="glyph"
      key={turn}
      onAnimationEnd={() => setMotion("none")}
    >
      {badgeText(count > 0 ? count : kept)}
    </span>
  );
}
