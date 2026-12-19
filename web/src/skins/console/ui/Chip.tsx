import type { ReactNode } from "react";

import { cx } from "../../../lib/cx";
import { noteTip } from "../../../components/ui/Tooltip";

/** A small fact beside a name: Fleet, a role, a desired release, "You". A word, never an icon. Focusable when it carries a tooltip. */
export function Chip({ tip, className, children }: Readonly<{ tip?: string; className?: string; children: ReactNode }>) {
  return (
    <span className={cx("c-chip", className)} {...noteTip(tip)}>
      <span className="c-chip-text">{children}</span>
      {tip && <span className="c-sr">, {tip}</span>}
    </span>
  );
}
