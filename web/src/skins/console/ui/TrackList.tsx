import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { Action } from "../../../core/actions";
import { Icon, type IconName } from "../../../icons";

import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";
import { filledColumns, useSkeletonRows } from "./rows";
import { ARRIVED, useArrivals } from "./Tick";

/**
 * A track's role:
 * - `stack`: title and a secondary line;
 * - `num`, `end`: aligned to the end edge;
 * - `optional`: hidden under 1024px, where its content moves to the stack's second line (`compactLine`).
 */
export type TrackKind = "stack" | "num" | "end" | "optional" | "plain";

export type Track<Row> = Readonly<{
  id: string;
  header: string;
  /** What the header row shows in place of `header`, such as a key of state marks; `header` stays its spoken name. */
  headerCell?: ReactNode;
  /** The track width at 1024px and up, as a grid track: `minmax(0, 1fr)`, `120px`, `auto`. */
  width: string;
  /** The width under 1024px; leave it out for a track that is hidden there (optional) or keeps its width. */
  compactWidth?: string;
  kind?: TrackKind;
  render: (row: Row) => ReactNode;
  /** Hides the header label visually (an end action track). */
  quietHeader?: boolean;
  /** How many lines a stack cell holds, so its placeholder keeps the row's height; two by default. */
  lines?: 1 | 2;
  /** The cell says nothing for this row; a track blank in every row is not drawn. */
  blank?: (row: Row) => boolean;
}>;

/**
 * A short list whose rows share column tracks: one CSS grid, rows on
 * subgrid, labels once in the header. Under 1024px the row's title link
 * covers the row (link it with `TrackTitle`); controls in a row stay above it.
 * Optional tracks drop under 1024px of window and under 400px of the list's
 * own width (a card in a row of three).
 */
/**
 * How many rows a fitting list shows: as many whole rows as its box holds
 * under its header, at least `least`, and never more than it has.
 */
export function fitCount(box: number, head: number, row: number, least: number, total: number): number {
  const room = row > 0 ? Math.floor((box - head) / row) : least;
  return Math.min(total, Math.max(least, room));
}

/**
 * What each shown row gains so the last one ends on the cell's bottom edge: the leftover shared equally, but only
 * while the cell cuts the list. A list that runs out of rows ends with its data.
 */
export function fitStretch(box: number, head: number, row: number, shown: number, total: number): number {
  if (shown === 0 || shown >= total) return 0;
  return Math.max(0, (box - head - shown * row) / shown);
}

/**
 * A fitting list (`fit`) takes its height from its cell, not from its rows, and
 * shows the rows that fill it; its box holds at least `fit` rows.
 */
function useFit(fit: number | undefined, total: number) {
  const box = useRef<HTMLDivElement>(null);
  // The share each row was given last time, so a row's own height is measured without it.
  const given = useRef(0);
  const [fitted, setFitted] = useState<Readonly<{ shown: number; least: number; row: number }> | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (fit === undefined || !element) return;
    const measure = () => {
      const head = element.querySelector<HTMLElement>(".c-tracklist-head")?.offsetHeight ?? 0;
      const natural = Math.max(0, (element.querySelector<HTMLElement>(".c-tracklist-row")?.offsetHeight ?? 0) - given.current);
      const shown = fitCount(element.clientHeight, head, natural, fit, total);
      const extra = fitStretch(element.clientHeight, head, natural, shown, total);
      given.current = extra;
      const next = { shown, least: head + fit * natural, row: natural + extra };
      setFitted((now) => (now?.shown === next.shown && now.least === next.least && Math.abs(now.row - next.row) < 0.5 ? now : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fit, total]);
  const shown = fit === undefined ? total : Math.min(total, fitted?.shown ?? fit);
  const style = fit !== undefined && fitted ? ({ minHeight: `${fitted.least}px`, "--c-fit-row": `${fitted.row}px` } as CSSProperties) : undefined;
  return { box, shown, style };
}

export function TrackList<Row>({ label, tracks: all, rows: every, rowKey, empty, header = true, loading = false, arrivals = false, fit, className }: Readonly<{
  label: string;
  tracks: readonly Track<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  empty?: ReactNode;
  /** Draw the header row; a list of one obvious shape may leave it out. A row of quiet labels only is never drawn, nor one whose only labels are of optional tracks while those are hidden. */
  header?: boolean;
  /** Placeholder rows on the same tracks, as many as the list showed last time. */
  loading?: boolean;
  /**
   * Rows that arrived while the view is open (A9). `true` works them out from
   * the rows shown, for a list that shows every row; a paged or filtered list
   * passes the set from `useArrivals` over all of the model's rows, so a page
   * turn or a cleared filter marks nothing.
   */
  arrivals?: boolean | ReadonlySet<string>;
  /** The list fills its cell: it shows the rows that fit, at least this many (the inbox on the root Home). */
  fit?: number;
  className?: string;
}>) {
  const fitting = useFit(fit, every.length);
  const rows = every.slice(0, fitting.shown);
  const tracked = useArrivals(arrivals === true ? rows.map(rowKey) : []);
  const fresh = typeof arrivals === "object" ? arrivals : tracked;
  const tracks = filledColumns(all, rows, loading);
  const style = {
    "--c-tracks": tracks.map((track) => track.width).join(" "),
    "--c-tracks-compact": tracks.filter((track) => track.kind !== "optional").map((track) => track.compactWidth ?? track.width).join(" "),
  } as CSSProperties;
  const placeholders = useSkeletonRows(label, rows.length, loading);
  if (!loading && rows.length === 0 && empty !== undefined) return <>{empty}</>;
  // The box measures the list's own width, so a narrow card drops optional tracks as a narrow window does.
  return (
    <div className="c-tracklist-box" data-fit={fit === undefined ? undefined : ""} ref={fitting.box} style={fitting.style}>
      <div aria-busy={loading || undefined} aria-label={label} className={cx("c-tracklist", className)} data-layout="rows" role="table" style={style}>
        {header && tracks.some((track) => !track.quietHeader) && (
          <div className={cx("c-tracklist-head", !tracks.some((track) => !track.quietHeader && track.kind !== "optional") && "c-tracklist-head-wide")} role="row">
            {tracks.map((track, index) => (
              <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="columnheader">
                {track.headerCell ? <><span className="c-sr">{track.header}</span>{track.headerCell}</> : track.quietHeader ? <span className="c-sr">{track.header}</span> : track.header}
              </span>
            ))}
          </div>
        )}
        {loading && Array.from({ length: placeholders }, (_, row) => (
          <div className="c-tracklist-row" data-from="1024" data-layout="one-line" key={row} role="row">
            {tracks.map((track, index) => (
              <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="cell">{placeholder(track, tracks.some((other) => other.kind === "optional"))}</span>
            ))}
          </div>
        ))}
        {!loading && rows.map((row) => (
          <div className={cx("c-tracklist-row", fresh.has(rowKey(row)) && ARRIVED)} data-from="1024" data-layout="one-line" key={rowKey(row)} role="row">
            {tracks.map((track, index) => (
              <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="cell">{track.render(row)}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A cell's placeholder: a title and its line for a stack, a small block at the
 * end edge, else one line. A one-line stack in a list with optional tracks
 * also holds the second line those tracks move to under 1024px, as its rows do.
 */
function placeholder<Row>(track: Track<Row>, optional: boolean) {
  if (track.kind === "stack") {
    return (
      <span className="c-track-stack-body">
        <Skeleton text width="55%" />
        {track.lines !== 1 && <Skeleton text width="35%" />}
        {track.lines === 1 && optional && <span className="c-track-line c-track-compact"><Skeleton text width="35%" /></span>}
      </span>
    );
  }
  if (track.kind === "end") return <Skeleton height={28} width={track.quietHeader ? 72 : 48} />;
  return <Skeleton text width={track.kind === "num" ? "3em" : "60%"} />;
}

/** A stack cell: the title (a link that covers the row on narrow widths) and its secondary line. */
function titleOf(title: ReactNode, href: string | undefined, run: Action | undefined, current: boolean, icon: IconName | undefined): ReactNode {
  const className = cx("c-track-title", icon && "c-track-title-icon");
  // An icon stays whole on the words' centreline; the words give way with an ellipsis.
  const content = icon ? <><Icon name={icon} size={18} /><span className="c-track-title-text">{title}</span></> : title;
  if (href) return <a className={className} href={href}>{content}</a>;
  if (run) return <button aria-current={current || undefined} className={className} data-action={run.id} onClick={run.run} type="button">{content}</button>;
  return <span className={className}>{content}</span>;
}

export function TrackTitle({ title, icon, href, action: run, current = false, line, compactLine }: Readonly<{
  title: ReactNode;
  /** A glyph before the title, such as a sign-in method's. */
  icon?: IconName;
  href?: string;
  /** A title that opens its row in place rather than at a link: the row's button. */
  action?: Action;
  /** The row that is open, marked as the current one. */
  current?: boolean;
  line?: ReactNode;
  /** What optional tracks show, on the second line, under 1024px. */
  compactLine?: ReactNode;
}>) {
  return (
    <span className="c-track-stack-body">
      {titleOf(title, href, run, current, icon)}
      {line && (
        <span className="c-track-line">
          {line}
          {compactLine && <span className="c-track-compact">{compactLine}</span>}
        </span>
      )}
      {/* Only the narrow layout has a second line: none is drawn from 1024px up. */}
      {!line && compactLine && <span className="c-track-line c-track-compact">{compactLine}</span>}
    </span>
  );
}
