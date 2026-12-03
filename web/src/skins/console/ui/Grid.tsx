import { createContext, type ReactNode } from "react";

import { cx } from "../../../lib/cx";

/**
 * The content grid, drawn as one ruled panel (ADR-0115): a 1px frame, its
 * cells parted by 1px lines. Auto kinds add columns with width from a minimum
 * column; fixed kinds keep the accepted column counts. Every kind stretches
 * the cards of one row to one height (R11).
 */
export type GridKind = "detail" | "stat" | "name" | "home" | "metrics" | "profile" | "stack";

/** Whether a card is drawn as a cell of a grid's ruled panel (true) or as a framed panel of its own. */
export const InGrid = createContext(false);

/** A `fill` grid takes the free height of its page or tab panel, and its row of cards grows with it, content at the top: a list that can grow, or the last section of a page where nothing can grow (R14). */
export function Grid({ kind, className, children, label, fill = false }: Readonly<{ kind: GridKind; className?: string; label?: string; fill?: boolean; children: ReactNode }>) {
  return <div aria-label={label} className={cx("c-grid", `c-grid-${kind}`, className)} data-fill={fill || undefined} data-layout="grid" role={label ? "group" : undefined} /* NOSONAR a named region of cards; <fieldset> is for form controls */><InGrid.Provider value>{children}</InGrid.Provider></div>;
}

/** The steps of the home grid: 2 columns from 1024px, 3 from 1200px, 4 from 2000px. */
export type HomeStep = 1024 | 1200 | 2000;
/** How many columns a cell takes at each step of the home grid, so a short row still reaches both edges. */
export type StepSpan = Readonly<Record<HomeStep, "1" | "2" | "full">>;

/** How many columns of a fixed grid a cell spans: one span at every width, or one per step of the home grid. */
export function GridCell({ span, className, children }: Readonly<{ span: "2" | StepSpan; className?: string; children: ReactNode }>) {
  const spans = typeof span === "string" ? `c-span-${span}` : (Object.entries(span) as [string, string][]).map(([step, value]) => `c-span-${step}-${value}`).join(" ");
  return <div className={cx("c-grid-cell", spans, className)}>{children}</div>;
}
