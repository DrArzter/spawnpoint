import type { ReactNode } from "react";

import { cx } from "../../lib/cx";
import type { Align, Side } from "../../lib/placement";

// The browser's own `title` waits about a second, never appears on a touch
// screen and cannot be reached from the keyboard. Anything a reader needs in
// order to understand a label gets this instead: an anchor that TipLayer shows
// on hover, keyboard focus or a tap. `side` and `align` ask for the placement;
// without `side` the nearest `data-tip-side` decides, else above.
//
// The one rule set (TipLayer keeps the behaviour, these helpers the markup):
// - A control carries its own tip in `data-tip`: its name while it shows only
//   an icon, what it does, or why it is refused. The control is the tab stop.
// - `noteTip`: words about something that is no control (a mark's label, a
//   definition, a reason). The anchor is a tab stop, and a tap toggles the tip.
// - `valueTip`: the whole of a value the page shows short (a time, a hash).
//   Not a tab stop, so a table of them adds no stops; a tap toggles the tip.
// - `data-cut`: a value its box may cut; the layer shows it only while it is cut.

type NoteTip = Readonly<{ "data-tip"?: string; tabIndex?: 0 }>;
type ValueTip = Readonly<{ "data-tip"?: string }>;

/** A note on something that is no control. `inControl`: it stands in a control, which is the tab stop. */
export function noteTip(text: string | null | undefined, inControl = false): NoteTip {
  if (!text) return {};
  return inControl ? { "data-tip": text } : { "data-tip": text, tabIndex: 0 };
}

/** The whole of a value shown short. */
export function valueTip(text: string | null | undefined): ValueTip {
  return text ? { "data-tip": text } : {};
}

export function Tooltip({ text, children, className, side, align }: Readonly<{ text: string; children: ReactNode; className?: string; side?: Side; align?: Align }>) {
  return (
    <span // NOSONAR the tooltip anchor is focusable on purpose; keyboard users reach the tip through focus
      className={cx("tip-anchor", className)}
      data-tip={text}
      data-tip-align={align}
      data-tip-side={side}
      tabIndex={0} // NOSONAR keyboard users reach the tip through focus
    >
      {children}
    </span>
  );
}
