import { useContext, type ReactNode } from "react";

import { cx } from "../../../lib/cx";
import { Icon } from "../../../icons";
import { InGrid } from "./Grid";
import { Skeleton } from "./Skeleton";
import { Tick } from "./Tick";

/** `bare`: a shell that lays its own parts out (the hero, a stat), with no head and no body box. */
export type CardBody = "pad" | "flush" | "kv" | "bare";

/**
 * A card: a cell of its grid's ruled panel, or a framed panel on its own (no
 * shadow either way). Its title and count at the start of the head, its actions at the
 * end. The body keeps its content at the top, so cards of one grid row share
 * one height without centring anything (R11). A `fill` card takes the free
 * height of its tab, and its body grows with it. A card of facts (`kv`) never
 * fills: it is as tall as its facts (R14); only content that can grow does.
 */
export function Card({ title, titleHref, meta, count, titleTip, actions, body = "pad", loading = false, fill = false, className, label, children }: Readonly<{
  title?: string;
  /** Where the title leads (the full list): the title itself is the one link, with a chevron, never a link alone at the end. */
  titleHref?: string;
  /** A fact after the title on the same line: "· 3 players". */
  meta?: ReactNode;
  count?: number;
  /** A short definition of the title, shown as its tooltip. */
  titleTip?: string;
  actions?: ReactNode;
  body?: CardBody;
  /** Its content is loading: the head keeps its height, with a placeholder where the title is not yet known. */
  loading?: boolean;
  /** Takes the free height of its tab panel. */
  fill?: boolean;
  className?: string;
  /** Names a card that has no visible title. */
  label?: string;
  children: ReactNode;
}>) {
  const cell = useContext(InGrid);
  return (
    <section aria-label={title ? undefined : label} className={cx("c-card", cell ? "c-card-cell" : "c-card-panel", className)} data-fill={(fill && body !== "kv") || undefined} data-layout="rail" data-scope="">
      {(title || loading) && (
        <header className="c-card-head" data-layout={actions ? "spread" : undefined}>
          <h2 data-rail="" data-tip={titleTip} tabIndex={titleTip ? 0 : undefined /* NOSONAR focusable tooltip trigger */}>
            {title && titleHref ? <a className="c-card-title-link" href={titleHref}>{title}<Icon name="chevron_right" size={16} /></a> : title || <Skeleton text width="7em" />}
            {count !== undefined && <span className="c-count"><Tick value={count} /></span>}
          </h2>
          {meta && <span className="c-card-meta">{meta}</span>}
          {actions && <div className="c-card-actions">{actions}</div>}
        </header>
      )}
      {body === "bare" ? children : <div className={cx("c-card-body", `c-card-body-${body}`)}><InGrid.Provider value={false}>{children}</InGrid.Provider></div>}
    </section>
  );
}
