// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { Action } from "../../../core/actions";
import { Icon, type IconName } from "../../../icons";

import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";
import { EmptyLoading } from "./Empty";
import { rememberedRows, useFilledColumns, useSkeletonRows } from "./rows";
import { RowProgress, type RowWork } from "./RowProgress";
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
  /** A one-line stack whose title carries a second line under 1024px (`TrackTitle`'s `compactLine`): its placeholder holds that line too. */
  compactLine?: boolean;
  /** The end cell holds controls (a button, a toggle, a copy): its placeholder is a small control, not a line of text. */
  control?: boolean;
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
/**
 * Where a preview's more-row leads: the full list's page, or the panel that holds it. `whole` is only for an
 * illustration's list (the front door's example): the whole rows its box holds, with no cap and no more-row, as its
 * left-out rows are no data a person needs.
 */
export type PreviewMore = Readonly<{ href: string }> | Readonly<{ action: Action }> | Readonly<{ whole: true }>;

/** The most slots a preview ever holds (owner rule: a preview is always limited, on a phone too). */
export const PREVIEW_CAP = 6;
/**
 * True in a cell whose height a person sets (a `Dashboard` card, ADR-0128): the preview shows the whole rows that
 * height holds, with no cap, and still ends in its more-row when rows are left out.
 */
export const PreviewFit = createContext(false);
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

/**
 * The most height a Grow of one band of previews takes (owner rule: a preview never stretches its rows): its tallest
 * cell's content, every row or the cap's slots. Null where the band holds anything else.
 */
export function growCap(contents: readonly number[], allLists: boolean): number | null { // NOSONAR a pure decision: the flag is its input, the cap its output
  return allLists && contents.length > 0 ? Math.max(...contents) : null;
}

const growNeeds = new WeakMap<HTMLElement, Map<HTMLElement, number>>();

// Hands a Grow the most height its previews take (page.css reads it from 1200px up): `content` is the box's card with
// every row or the cap's slots; null when the box leaves.
function reportToGrow(box: HTMLElement, content: number | null) {
  const grow = box.closest<HTMLElement>(".c-grow");
  if (!grow) return;
  const needs = growNeeds.get(grow) ?? new Map<HTMLElement, number>();
  growNeeds.set(grow, needs);
  if (content === null) needs.delete(box); else needs.set(box, content);
  const bodies = Array.from(grow.querySelectorAll(".c-card-body"));
  const allLists = grow.children.length === 1 && grow.firstElementChild?.matches(".c-grid-band") === true && bodies.length === needs.size && bodies.every((body) => body.querySelector(".c-tracklist-box[data-preview]"));
  const cap = growCap([...needs.values()], allLists);
  if (cap === null) grow.style.removeProperty("--c-grow-cap"); else grow.style.setProperty("--c-grow-cap", `${Math.ceil(cap)}px`);
}

/**
 * A preview is always limited: to PREVIEW_CAP slots, and where a Grow limits its box (page.css makes the box
 * size-contained there) to the whole rows the box holds. The tallest row sets the slot, so a row that wraps is
 * never cut.
 */
function usePreview(preview: PreviewMore | undefined, total: number, folds: boolean) {
  const fit = useContext(PreviewFit);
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
      // An illustration's list fills the whole rows its box holds; every other preview stops at the cap.
      // A list that folds its left-out rows fills a box a sibling sized, to the last whole row; unlimited, it stops at the cap.
      // In a cell whose height a person set (PreviewFit), the cell alone limits the rows.
      const cap = (fit && limited) || (preview !== undefined && "whole" in preview && !(folds && !limited)) ? Math.max(total, PREVIEW_LEAST) : PREVIEW_CAP;
      const slots = previewSlots(limited ? height : null, head, natural, PREVIEW_LEAST, cap);
      const cut = limited && total > slots;
      // In a fitted cell the rows keep their one height, so their lines meet the next card's (owner rule).
      const extra = limited && !fit ? Math.floor(previewStretch(height, head, natural, Math.min(slots, total), cut)) : 0;
      const card = element.closest<HTMLElement>(".c-card");
      if (limited && card) {
        // The Grow around the box (the band's rules, the card's head above, the body's end below) plus the box with every
        // row, or the cap's slots. Measured by edges, not as card minus box: a box taller than its scrolling body would read too little.
        const body = element.closest<HTMLElement>(".c-card-body") ?? card;
        // The Grow's edges, so the band's own rules count too.
        const frame = (element.closest<HTMLElement>(".c-grow") ?? card).getBoundingClientRect();
        const below = frame.bottom - body.getBoundingClientRect().bottom + Number.parseFloat(getComputedStyle(body).paddingBottom || "0");
        const chrome = element.getBoundingClientRect().top + body.scrollTop - frame.top + below;
        reportToGrow(element, chrome + head + Math.min(total, cap) * natural);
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
  }, [preview, total, folds, fit]);
  const counted = preview === undefined ? { shown: total, more: 0 } : previewCount(fitted?.slots ?? PREVIEW_CAP, total);
  // An illustration's list fills its slots with rows, with no more-row in the last.
  const { shown, more } = preview !== undefined && "whole" in preview ? { shown: Math.min(total, fitted?.slots ?? total), more: 0 } : counted;
  const style = fitted ? ({ minHeight: fitted.least ? `${fitted.least}px` : undefined, "--c-preview-row": `${fitted.row}px` } as CSSProperties) : undefined;
  return { box, shown, more, style, slots: fitted?.slots ?? null, fit };
}

/** How much wider a tight list must get before it tries its optional tracks again, so it does not flip at one width. */
const TIGHT_SLACK = 48;

/**
 * In a cell whose width a person sets (PreviewFit), a list whose cells do not fit drops its optional tracks, as a
 * narrow window does: a value is never cut. It takes them back when the cell is wider by a margin.
 */
function useTight(box: Readonly<{ current: HTMLDivElement | null }>, on: boolean, rows: number): boolean {
  const [tight, setTight] = useState(false);
  const need = useRef(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!on || !element) return;
    const check = () => {
      const width = element.clientWidth;
      if (need.current > 0) {
        if (width >= need.current) { need.current = 0; setTight(false); }
        return;
      }
      // A cell is cut when its content is wider than the cell; a header cell also when it wraps to a second line
      // (a state key), since the header is one line.
      const cells = element.querySelectorAll<HTMLElement>(".c-tracklist-row > .c-track:not(.c-track-stack, .c-track-span)");
      const heads = element.querySelectorAll<HTMLElement>(".c-tracklist-head > *:not(.c-sr)");
      const cut = Array.from(cells).some((cell) => cell.scrollWidth > cell.clientWidth + 1)
        || Array.from(heads).some((cell) => cell.scrollWidth > cell.clientWidth + 1 || cell.scrollHeight > cell.clientHeight + 1);
      if (cut) { need.current = width + TIGHT_SLACK; setTight(true); }
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [box, on, rows, tight]);
  return on && tight;
}

/** The rows a preview shows: the first that fit, or, when the rest fold, all but the last slot and the rest as one row. */
function previewRows<Row>(every: readonly Row[], shown: number, slots: number | null, fold: ((rest: readonly Row[]) => Row) | undefined): readonly Row[] {
  if (fold === undefined || slots === null || every.length <= slots) return every.slice(0, shown);
  return [...every.slice(0, slots - 1), fold(every.slice(slots - 1))];
}

export function TrackList<Row>({ label, tracks: all, rows: every, rowKey, empty, header = true, loading = false, expected, least, arrivals = false, progress, preview, fold, className }: Readonly<{
  label: string;
  tracks: readonly Track<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** What an empty list shows; `null` shows nothing. Given, a list that was empty last time loads as it, not as rows. */
  empty?: ReactNode;
  /** Draw the header row; a list of one obvious shape may leave it out. A row of quiet labels only is never drawn, nor one whose only labels are of optional tracks while those are hidden. */
  header?: boolean;
  /** Placeholder rows on the same tracks, as many as the list showed last time. */
  loading?: boolean;
  /** While loading, the rows the list will hold when the snapshot already says, so the skeleton draws that many. */
  expected?: number;
  /** While loading, the rows the list holds at least when the snapshot says so; the skeleton draws no fewer. */
  least?: number;
  /**
   * Rows that arrived while the view is open (A9). `true` works them out from
   * the rows shown, for a list that shows every row; a paged or filtered list
   * passes the set from `useArrivals` over all of the model's rows, so a page
   * turn or a cleared filter marks nothing.
   */
  arrivals?: boolean | ReadonlySet<string>;
  /** The operation that holds a row, drawn as a rule along the row's bottom edge (A28); null for a row at rest. */
  progress?: (row: Row) => RowWork | null;
  /**
   * A preview of a longer list in a cell (owner rule): where a Grow limits the cell, whole rows only, as many as fit,
   * and a last more-row that names how many are left out and opens the full list here. No row is cut, none scrolls.
   */
  preview?: PreviewMore;
  /**
   * With `preview={{ whole: true }}`: the rows left out of the slots, as one row of the list's own tracks in the last
   * slot, so a list whose rows add up (spend by service) loses none of its total. The slots are the whole rows the
   * cell holds where a sibling sizes it (`Grid fit`), else the cap's.
   */
  fold?: (rest: readonly Row[]) => Row;
  className?: string;
}>) {
  const folds = fold !== undefined && preview !== undefined && "whole" in preview;
  const fitting = usePreview(preview, every.length, folds);
  const rows = previewRows(every, fitting.shown, fitting.slots, folds ? fold : undefined);
  const tight = useTight(fitting.box, useContext(PreviewFit), loading ? -1 : rows.length);
  const tracked = useArrivals(arrivals === true ? rows.map(rowKey) : []);
  const fresh = typeof arrivals === "object" ? arrivals : tracked;
  const tracks = useFilledColumns(label, all, rows, loading);
  const style = {
    "--c-tracks": tracks.map((track) => track.width).join(" "),
    "--c-tracks-compact": tracks.filter((track) => track.kind !== "optional").map((track) => track.compactWidth ?? track.width).join(" "),
  } as CSSProperties;
  const capped = (value: number | undefined) => (value === undefined || preview === undefined || "whole" in preview ? value : Math.min(value, PREVIEW_CAP));
  const placeholders = useSkeletonRows(label, rows.length, loading, { exact: capped(expected), least: capped(least) });
  // Empty means the list has no rows, not that a preview's one slot holds only its more-row.
  if (!loading && every.length === 0 && empty !== undefined) return <>{empty}</>;
  // A list that was empty the last time loads as its empty state, not as a row the content will not have.
  // A list that shows nothing when empty (`empty={null}`) loads as nothing too.
  if (loading && every.length === 0 && empty !== undefined && rememberedRows(label) === 0) return empty === null ? null : <EmptyLoading empty={empty} label={label} />;
  // The box measures the list's own width, so a narrow card drops optional tracks as a narrow window does.
  return (
    <div className="c-tracklist-box" data-preview={preview === undefined ? undefined : ""} data-cap={preview === undefined || "whole" in preview || fitting.fit ? undefined : PREVIEW_CAP} data-tight={tight ? "" : undefined} data-total={preview === undefined || "whole" in preview || loading ? undefined : every.length} ref={fitting.box} style={fitting.style}>
      <div aria-busy={loading || undefined} aria-label={label} className={cx("c-tracklist", className)} data-layout="rows" role="table" style={style}>
        {header && tracks.some((track) => !track.quietHeader) && (
          <div className={cx("c-tracklist-head", !tracks.some((track) => !track.quietHeader && track.kind !== "optional") && "c-tracklist-head-wide")} role="row">
            {tracks.map((track, index) => (
              <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="columnheader">
                {headerContent(track)}
              </span>
            ))}
          </div>
        )}
        {loading && Array.from({ length: placeholders }, (_, row) => (
          <div className="c-tracklist-row" data-from="1024" data-layout="one-line" key={row} role="row">
            {tracks.map((track, index) => (
              <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="cell">{placeholder(track)}</span>
            ))}
          </div>
        ))}
        {!loading && rows.map((row) => {
          const work = progress?.(row) ?? null;
          return (
            <div className={cx("c-tracklist-row", fresh.has(rowKey(row)) && ARRIVED)} data-from="1024" data-layout="one-line" key={rowKey(row)} role="row">
              {tracks.map((track, index) => (
                <span className={cx("c-track", track.kind && `c-track-${track.kind}`)} data-rail={index === 0 ? "" : undefined} key={track.id} role="cell">{track.render(row)}</span>
              ))}
              {work && <RowProgress work={work} />}
            </div>
          );
        })}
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
 * end edge, else one line. A one-line stack whose title has a compact line also
 * holds the second line its rows show under 1024px.
 */
function headerContent<Row>(track: Track<Row>) {
  if (track.headerCell) return <><span className="c-sr">{track.header}</span>{track.headerCell}</>;
  return track.quietHeader ? <span className="c-sr">{track.header}</span> : track.header;
}

function placeholder<Row>(track: Track<Row>) {
  if (track.placeholder !== undefined) return track.placeholder;
  if (track.kind === "stack") {
    return (
      <span className="c-track-stack-body">
        <Skeleton text width="55%" />
        {/* The second line stands in the secondary line's own type, so it is as tall as the line it holds. */}
        {track.lines !== 1 && <span className="c-track-line"><Skeleton text width="35%" /></span>}
        {track.lines === 1 && track.compactLine && <span className="c-track-line c-track-compact"><Skeleton text width="35%" /></span>}
      </span>
    );
  }
  // A control's height, which grows to a touch target on a coarse pointer as the row's buttons do; an end cell of
  // words (a time, a state) is one line.
  if (track.control) return <Skeleton height="var(--c-ctl-sm)" width={track.quietHeader ? 72 : 48} />;
  if (track.kind === "end") return <Skeleton text width="4em" />;
  return <Skeleton text width={track.kind === "num" ? "3em" : "60%"} />;
}

/** A stack cell: the title (a link that covers the row on narrow widths) and its secondary line. */
function titleOf(title: ReactNode, href: string | undefined, run: Action | undefined, current: boolean, icon: IconName | undefined): ReactNode {
  const className = cx("c-track-title", icon && "c-track-title-icon");
  // An icon stays whole on the words' centreline; the words give way with an ellipsis.
  const content = icon ? <><Icon name={icon} size={18} /><span className="c-track-title-text">{title}</span></> : title;
  if (href) return <a className={className} href={href}>{content}</a>;
  // The Action's hint is the title's tooltip: one line on what the row opens (ADR-0127's features).
  if (run) return <button aria-current={current || undefined} className={className} data-action={run.id} data-tip={run.hint} onClick={run.run} type="button">{content}</button>;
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
