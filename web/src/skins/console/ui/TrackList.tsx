import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { Action } from "../../../core/actions";
import { Icon, type IconName } from "../../../icons";

import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";
import { filledColumns, useSkeletonRows } from "./rows";
import { ARRIVED, useArrivals } from "./Tick";
import { t } from "../../../i18n";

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
  /** The cell's placeholder while the list loads, at the loaded cell's size, where a text line would not keep it (a Meter). */
  placeholder?: ReactNode;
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
/** Where a preview's more-row leads: the full list's page, or the panel that holds it. */
export type PreviewMore = Readonly<{ href: string }> | Readonly<{ action: Action }>;

/** The most slots a preview ever holds (owner rule: a preview is always limited, on a phone too). */
export const PREVIEW_CAP = 6;
/** The least slots a preview holds: two, so a preview with entries always shows at least one whole row before its more-row. */
export const PREVIEW_LEAST = 2;

/**
 * How many slots a preview holds: as many whole rows (of the tallest row's height) as its box holds under its
 * header where a Grow limits the box, at least `least`; never more than `cap`. An unlimited box holds `cap`.
 */
export function previewSlots(box: number | null, head: number, row: number, least: number, cap: number): number {
  if (box === null || row <= 0) return cap;
  return Math.min(cap, Math.max(least, Math.floor((box - head) / row)));
}

/**
 * What a preview shows in its slots: every row when they fit; else the first rows and, in the last slot, a more-row
 * that names how many are left out, so no row is hidden silently and none is cut.
 */
export function previewCount(slots: number, total: number): Readonly<{ shown: number; more: number }> {
  if (total <= slots) return { shown: total, more: 0 };
  return { shown: slots - 1, more: total - (slots - 1) };
}

/**
 * What each slot gains so the last one ends on the cell's bottom edge: the leftover shared equally, but only while
 * the list is cut. A list that runs out of rows ends with its data.
 */
export function previewStretch(box: number, head: number, row: number, slots: number, cut: boolean): number {
  if (slots === 0 || !cut) return 0;
  const left = box - head - slots * row;
  // Only a leftover smaller than one slot is shared; more means the cap stopped the list, and its Grow ends at its content.
  return left > 0 && left < row ? left / slots : 0;
}

/** What a preview's card needs in its Grow: its height with every row (or the cap's slots), and with its least slots. */
type PreviewNeed = Readonly<{ complete: boolean; content: number; least: number }>;

/**
 * The height a Grow of one band of lists takes from its lists (owner rule: no gap under a list beside a preview):
 * at least its tallest complete list, so that list is never cut and a preview beside it ends level with it, and at
 * most its tallest cell's content, so a capped preview never stretches its rows. Null where the band holds anything
 * else, or where no list is complete (then --c-grow-min holds).
 */
export function growFromLists(needs: readonly PreviewNeed[], allLists: boolean): Readonly<{ fit: number | null; cap: number | null }> {
  if (!allLists || needs.length === 0) return { fit: null, cap: null };
  const complete = needs.filter((need) => need.complete);
  const fit = complete.length === 0 ? null : Math.max(...complete.map((need) => need.content), ...needs.filter((need) => !need.complete).map((need) => need.least));
  return { fit, cap: Math.max(...needs.map((need) => need.content), fit ?? 0) };
}

const growNeeds = new WeakMap<HTMLElement, Map<HTMLElement, PreviewNeed>>();

// Hands a Grow its least and most height from the previews in it (page.css reads them from 1200px up).
function reportToGrow(box: HTMLElement, need: PreviewNeed | null) {
  const grow = box.closest<HTMLElement>(".c-grow");
  if (!grow) return;
  const needs = growNeeds.get(grow) ?? new Map<HTMLElement, PreviewNeed>();
  growNeeds.set(grow, needs);
  if (need) needs.set(box, need); else needs.delete(box);
  const bodies = Array.from(grow.querySelectorAll(".c-card-body"));
  const allLists = grow.children.length === 1 && grow.firstElementChild?.matches(".c-grid-band") === true && bodies.length === needs.size && bodies.every((body) => body.querySelector(".c-tracklist-box[data-preview]"));
  const { fit, cap } = growFromLists([...needs.values()], allLists);
  for (const [name, value] of [["--c-grow-fit", fit], ["--c-grow-cap", cap]] as const) {
    if (value === null) grow.style.removeProperty(name); else grow.style.setProperty(name, `${Math.ceil(value)}px`);
  }
}

/**
 * A preview is always limited: to PREVIEW_CAP slots, and where a Grow limits its box (page.css makes the box
 * size-contained there) to the whole rows the box holds. The tallest row sets the slot, so a row that wraps is
 * never cut.
 */
function usePreview(preview: PreviewMore | undefined, total: number) {
  const box = useRef<HTMLDivElement>(null);
  const [fitted, setFitted] = useState<Readonly<{ slots: number; least: number; row: number }> | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (preview === undefined || !element) return;
    const measure = () => {
      const limited = getComputedStyle(element).contain.includes("size");
      const head = element.querySelector<HTMLElement>(".c-tracklist-head")?.offsetHeight ?? 0;
      // Each row's own height, read with the slot height cleared: a row the content made taller than its slot (after
      // a resize) must not read as a stretched one. Fractional: offsetHeight rounds a 60.4px row down, and six of them
      // would overflow the box.
      const slot = element.style.getPropertyValue("--c-preview-row");
      element.style.setProperty("--c-preview-row", "0px");
      const heights = Array.from(element.querySelectorAll<HTMLElement>(".c-tracklist-row"), (row) => row.getBoundingClientRect().height);
      if (slot) element.style.setProperty("--c-preview-row", slot); else element.style.removeProperty("--c-preview-row");
      // Whole pixels: a slot rounded up and a share rounded down, so sub-pixel rows never add up past the box.
      const natural = Math.ceil(Math.max(0, ...heights));
      // The box's own fractional height: clientHeight rounds, and a rounded-up box would let the last row overflow it.
      const height = element.getBoundingClientRect().height;
      const slots = previewSlots(limited ? height : null, head, natural, PREVIEW_LEAST, PREVIEW_CAP);
      const cut = limited && total > slots;
      const extra = limited ? Math.floor(previewStretch(height, head, natural, Math.min(slots, total), cut)) : 0;
      const card = element.closest<HTMLElement>(".c-card");
      if (limited && card) {
        // The Grow around the box (the band's rules, the card's head above, the body's end below) plus the box with every
        // row, or the cap's slots. Measured by edges, not as card minus box: a box taller than its scrolling body would read too little.
        const body = element.closest<HTMLElement>(".c-card-body") ?? card;
        // The Grow's edges, so the band's own rules count too.
        const frame = (element.closest<HTMLElement>(".c-grow") ?? card).getBoundingClientRect();
        const below = frame.bottom - body.getBoundingClientRect().bottom + Number.parseFloat(getComputedStyle(body).paddingBottom || "0");
        const chrome = element.getBoundingClientRect().top + body.scrollTop - frame.top + below;
        reportToGrow(element, { complete: total <= PREVIEW_CAP, content: chrome + head + Math.min(total, PREVIEW_CAP) * natural, least: chrome + head + PREVIEW_LEAST * natural });
      } else reportToGrow(element, null);
      const next = { slots, least: limited ? head + PREVIEW_LEAST * natural : 0, row: natural + extra };
      setFitted((now) => (now?.slots === next.slots && now.least === next.least && Math.abs(now.row - next.row) < 0.5 ? now : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Rows change height when the fonts arrive, and a box its Grow sized from them would not resize to say so.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) measure(); });
    return () => { live = false; observer.disconnect(); reportToGrow(element, null); };
  }, [preview, total]);
  const { shown, more } = preview === undefined ? { shown: total, more: 0 } : previewCount(fitted?.slots ?? PREVIEW_CAP, total);
  const style = fitted ? ({ minHeight: fitted.least ? `${fitted.least}px` : undefined, "--c-preview-row": `${fitted.row}px` } as CSSProperties) : undefined;
  return { box, shown, more, style };
}

export function TrackList<Row>({ label, tracks: all, rows: every, rowKey, empty, header = true, loading = false, arrivals = false, preview, className }: Readonly<{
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
  /**
   * A preview of a longer list in a cell (owner rule): where a Grow limits the cell, whole rows only, as many as fit,
   * and a last more-row that names how many are left out and opens the full list here. No row is cut, none scrolls.
   */
  preview?: PreviewMore;
  className?: string;
}>) {
  const fitting = usePreview(preview, every.length);
  const rows = every.slice(0, fitting.shown);
  const tracked = useArrivals(arrivals === true ? rows.map(rowKey) : []);
  const fresh = typeof arrivals === "object" ? arrivals : tracked;
  const tracks = filledColumns(all, rows, loading);
  const style = {
    "--c-tracks": tracks.map((track) => track.width).join(" "),
    "--c-tracks-compact": tracks.filter((track) => track.kind !== "optional").map((track) => track.compactWidth ?? track.width).join(" "),
  } as CSSProperties;
  const placeholders = useSkeletonRows(label, rows.length, loading);
  // Empty means the list has no rows, not that a preview's one slot holds only its more-row.
  if (!loading && every.length === 0 && empty !== undefined) return <>{empty}</>;
  // The box measures the list's own width, so a narrow card drops optional tracks as a narrow window does.
  return (
    <div className="c-tracklist-box" data-preview={preview === undefined ? undefined : ""} data-cap={preview === undefined ? undefined : PREVIEW_CAP} data-total={preview === undefined || loading ? undefined : every.length} ref={fitting.box} style={fitting.style}>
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
        {/* The rows left out of a preview: one more-row in the list's grid, its words in one cell across every track, so it
            never sizes a track; open from across the row. */}
        {!loading && preview && fitting.more > 0 && (
          <div className="c-tracklist-row c-tracklist-more" data-from="1024" data-layout="one-line" data-more={fitting.more} role="row">
            <span className="c-track c-track-span" data-rail="" role="cell">
              <TrackTitle href={"href" in preview ? preview.href : undefined} action={"action" in preview ? preview.action : undefined} title={t("ui.moreCount", { count: fitting.more })} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A cell's placeholder: the track's own where it names one, a title and its line for a stack, a small block at the
 * end edge, else one line. A one-line stack in a list with optional tracks
 * also holds the second line those tracks move to under 1024px, as its rows do.
 */
function placeholder<Row>(track: Track<Row>, optional: boolean) {
  if (track.placeholder !== undefined) return track.placeholder;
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
