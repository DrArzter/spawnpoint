import { createContext, type ReactNode } from "react";

import { cx } from "../../../lib/cx";

/**
 * The content grid, drawn as one ruled panel (ADR-0115): a 1px frame, its
 * cells parted by 1px lines. Auto kinds add columns with width from a minimum
 * column; fixed kinds keep the accepted column counts. Every kind stretches
 * the cards of one row to one height (R11).
 */
export type GridKind = "detail" | "stat" | "name" | "band" | "metrics" | "profile";

/** Whether a card is drawn as a cell of a grid's ruled panel (true) or as a framed panel of its own. */
export const InGrid = createContext(false);

/** A grid is as tall as its rows; in a page's `Grow` its rows share the free height (R14, `Page`). */
export function Grid({ kind, className, children, label }: Readonly<{ kind: GridKind; className?: string; label?: string; children: ReactNode }>) {
  return <div aria-label={label} className={cx("c-grid", `c-grid-${kind}`, className)} data-layout="grid" role={label ? "group" : undefined} /* NOSONAR a named region of cards; <fieldset> is for form controls */><InGrid.Provider value>{children}</InGrid.Provider></div>;
}
