import { useEffect, useLayoutEffect, type RefObject } from "react";

// The rows each list showed, kept for the tab's session so a reload draws as many placeholders as the list held.
const SHOWN_KEY = "spawnpoint.skeleton-rows";
const shown = new Map<string, number>(readShown());

function readShown(): [string, number][] {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(SHOWN_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? Object.entries(raw).filter((entry): entry is [string, number] => typeof entry[1] === "number") : [];
  } catch {
    return [];
  }
}

function remember(label: string, count: number) {
  if (shown.get(label) === count) return;
  shown.set(label, count);
  try {
    window.sessionStorage.setItem(SHOWN_KEY, JSON.stringify(Object.fromEntries(shown)));
  } catch {
    // Storage is full or blocked: the counts stay for this page only.
  }
}

/**
 * How many placeholder rows a list draws while it loads: the rows it already
 * knows (a fixed list), else the count the snapshot gave before the rows
 * (`known.exact`), else as many as it showed the last time in this tab's
 * session, else a few; never fewer than `known.least`, the rows the snapshot
 * says it holds at least. A list that comes back (another world's backups) is
 * then as tall in its skeleton as in its content.
 */
export function useSkeletonRows(label: string, count: number, loading: boolean, known: Readonly<{ exact?: number; least?: number }> = {}, fallback = 3): number {
  useEffect(() => {
    if (!loading) remember(label, count);
  }, [label, count, loading]);
  return skeletonRows(count, known, shown.get(label), fallback);
}

/**
 * How many rows a list held the last time it showed in this tab's session, or
 * undefined: a card whose skeleton takes a different shape when the list was
 * empty (an empty state, not rows) reads it while it loads.
 */
export function useShownRows(label: string, count: number, loading: boolean): number | undefined {
  useEffect(() => {
    if (!loading) remember(label, count);
  }, [label, count, loading]);
  return shown.get(label);
}

/** The rule `useSkeletonRows` keeps, given the count the list showed last time (`remembered`). */
export function skeletonRows(count: number, known: Readonly<{ exact?: number; least?: number }>, remembered: number | undefined, fallback = 3): number {
  if (count > 0) return count;
  if (known.exact !== undefined) return Math.max(1, known.exact);
  return Math.max(1, known.least ?? 0, remembered ?? known.least ?? fallback);
}

/** How many rows a list showed the last time in this tab's session, or undefined; 0 means its empty state showed. */
export function rememberedRows(label: string): number | undefined {
  return shown.get(label);
}

type Blankable<Row> = Readonly<{ id: string; blank?: (row: Row) => boolean }>;

/**
 * The columns a list draws: one that is `blank` in every loaded row says
 * nothing, so it goes. While the rows load, the columns that went the last
 * time (`dropped`) stay out of the placeholder too; with no rows, all stay.
 */
export function filledColumns<Row, Column extends Blankable<Row>>(columns: readonly Column[], rows: readonly Row[], loading: boolean, dropped: ReadonlySet<string> = new Set()): readonly Column[] {
  if (loading) return columns.filter((column) => column.blank === undefined || !dropped.has(column.id));
  if (rows.length === 0) return columns;
  return columns.filter((column) => column.blank === undefined || !rows.every(column.blank));
}

// The blank columns each list left out, kept for the tab's session beside its row count.
const DROPPED_KEY = "spawnpoint.skeleton-columns";
const dropped = new Map<string, readonly string[]>(readDropped());

function readDropped(): [string, readonly string[]][] {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(DROPPED_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? Object.entries(raw).filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((id) => typeof id === "string")) : [];
  } catch {
    return [];
  }
}

function rememberDropped(label: string, ids: readonly string[]) {
  if ((dropped.get(label) ?? []).join(" ") === ids.join(" ")) return;
  dropped.set(label, ids);
  try {
    window.sessionStorage.setItem(DROPPED_KEY, JSON.stringify(Object.fromEntries(dropped)));
  } catch {
    // Storage is full or blocked: the columns stay for this page only.
  }
}

/**
 * `filledColumns` for a list with a label: a loaded list with rows records the
 * blank columns it left out, and its next placeholder leaves them out too, so
 * a column that says nothing does not stand in the skeleton (a phone stacks
 * every column of a record, so it would add a line).
 */
export function useFilledColumns<Row, Column extends Blankable<Row>>(label: string, columns: readonly Column[], rows: readonly Row[], loading: boolean): readonly Column[] {
  const filled = filledColumns(columns, rows, loading, new Set(dropped.get(label) ?? []));
  const left = loading || rows.length === 0 ? null : columns.filter((column) => !filled.includes(column)).map((column) => column.id);
  const key = left?.join(" ");
  useEffect(() => {
    if (key !== undefined) rememberDropped(label, key === "" ? [] : key.split(" "));
  }, [label, key]);
  return filled;
}

export type Tracks =Readonly<{ table: number; columns: readonly number[]; act: number | null }>;

const tracks = new Map<string, Tracks>();

/**
 * What a loading table gets back from an earlier visit: the widths, only for
 * the same columns at the same table width (±1px), else nothing, so a width
 * taken on a desktop never reaches a phone's placeholder.
 */
export function restoredTracks(known: Tracks | undefined, columns: number, width: number): Tracks | null {
  if (!known || known.columns.length !== columns || Math.abs(known.table - width) > 1) return null;
  return known;
}

/**
 * A table's column widths, kept per list like its row count. A loaded table
 * records the widths its header cells took; a loading one of the same width
 * puts them back on the header, so the columns do not move when the content
 * replaces the placeholders. The action column's content width goes to
 * --c-act-w, which its placeholder reads. Both come back only at the width
 * they were taken at; a record layout (no header shown) records nothing.
 */
export function useColumnWidths(label: string, loading: boolean, table: RefObject<HTMLTableElement | null>, rows: number): void {
  useLayoutEffect(() => {
    const element = table.current;
    const cells = element?.tHead?.rows[0] ? [...element.tHead.rows[0].cells] : [];
    if (!element || cells.length === 0) return;
    if (loading) {
      const known = restoredTracks(tracks.get(label), cells.length, element.clientWidth);
      if (!known) return;
      cells.forEach((cell, index) => { cell.style.width = `${known.columns[index]}px`; });
      if (known.act !== null) element.style.setProperty("--c-act-w", `${known.act}px`);
      return;
    }
    cells.forEach((cell) => { cell.style.width = ""; });
    element.style.removeProperty("--c-act-w");
    if (element.tHead!.offsetHeight === 0) return;
    const act = element.querySelector<HTMLElement>("tbody td.c-col-act");
    const first = act?.firstElementChild?.getBoundingClientRect();
    const last = act?.lastElementChild?.getBoundingClientRect();
    const content = first && last ? Math.round(last.right - first.left) : null;
    tracks.set(label, { table: element.clientWidth, columns: cells.map((cell) => cell.getBoundingClientRect().width), act: content });
  }, [label, loading, table, rows]);
}
