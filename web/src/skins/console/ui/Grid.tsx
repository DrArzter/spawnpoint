import { createContext, type ReactNode } from "react";

import { cx } from "../../../lib/cx";

/**
 * The content grid, drawn as one ruled panel (ADR-0115): a 1px frame, its
 * cells parted by 1px lines. Auto kinds add columns with width from a minimum
 * column; fixed kinds keep the accepted column counts. Every kind stretches
 * the cards of one row to one height (R11).
 */
export type GridKind = "detail" | "stat" | "name" | "band" | "metrics" | "profile" | "stack";

/** Whether a card is drawn as a cell of a grid's ruled panel (true) or as a framed panel of its own. */
export const InGrid = createContext(false);

/** A `fill` grid takes the free height of its page or tab panel, and its row of cards grows with it, content at the top: a list that can grow, or the last section of a page where nothing can grow (R14). */
export function Grid({ kind, className, children, label, fill = false }: Readonly<{ kind: GridKind; className?: string; label?: string; fill?: boolean; children: ReactNode }>) {
  return <div aria-label={label} className={cx("c-grid", `c-grid-${kind}`, className)} data-fill={fill || undefined} data-layout="grid" role={label ? "group" : undefined} /* NOSONAR a named region of cards; <fieldset> is for form controls */><InGrid.Provider value>{children}</InGrid.Provider></div>;
}
