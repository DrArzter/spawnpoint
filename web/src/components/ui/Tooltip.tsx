import type { ReactNode } from "react";

import { cx } from "../../lib/cx";
import type { Align, Side } from "../../lib/placement";

// The browser's own `title` waits about a second, never appears on a touch
// screen and cannot be reached from the keyboard. Anything a reader needs in
// order to understand a label gets this instead: an anchor that TipLayer shows
// on hover, keyboard focus or a tap. `side` and `align` ask for the placement;
// without `side` the nearest `data-tip-side` decides, else above.
export function Tooltip({ text, children, className, side, align }: Readonly<{ text: string; children: ReactNode; className?: string; side?: Side; align?: Align }>) {
  return (
    <span // NOSONAR the tooltip anchor is focusable on purpose; keyboard users reach the tip through focus
      className={cx("tip-anchor", className)}
      data-tip={text}
      data-tip-align={align}
      data-tip-side={side}
      data-tip-tap=""
      tabIndex={0} // NOSONAR keyboard users reach the tip through focus
    >
      {children}
    </span>
  );
}
