/*
 * A dashboard's cards as a tiling (ADR-0128): bands down the page, columns across a band, cards stacked in a column. The widths of a band's columns always add up to the grid, and the heights
 * of every column in a band add up to the band's height, so a hole and an overlap cannot be written down. What is kept
 * is what is drawn: `boxes` is the only reading of a tiling, and `place` is the only answer to a drag, for the preview
 * and for the drop alike. Pure: no DOM and no storage.
 */

export const COLUMNS = 12;
/** The least width of any card, in columns, and the least height, in rows. A card may ask for more (`CardRule`). */
export const MIN_W = 3;
export const MIN_H = 2;

/** A card the panel knows: its default place, and the least size its content needs. */
export type CardRule = Readonly<{ id: string; x: number; y: number; w: number; h: number; minW?: number; minH?: number }>;
export type Tile = Readonly<{ id: string; h: number }>;
export type Column = Readonly<{ w: number; tiles: readonly Tile[] }>;
export type Band = Readonly<{ columns: readonly Column[] }>;
export type Tiling = Readonly<{ bands: readonly Band[] }>;
/** A drawn card, in columns and rows. */
export type TileBox = Readonly<{ id: string; x: number; y: number; w: number; h: number }>;
/**
 * Where a card in the hand goes, always said against another card: beside it (a new column of its band), over or under
 * it (in its column), or as a band of its own above or below that card's band.
 */
export type Side = "left" | "right" | "top" | "bottom" | "above" | "below";
export type Target = Readonly<{ card: string; side: Side }>;
/** The pointer on the grid, in columns and rows, with fractions. */
export type Pointer = Readonly<{ col: number; row: number }>;

type Least = (id: string) => Readonly<{ w: number; h: number }>;
const leastBy = (rules: readonly CardRule[]): Least => (id) => {
  const rule = rules.find((item) => item.id === id);
  return { w: rule?.minW ?? MIN_W, h: rule?.minH ?? MIN_H };
};
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const heightOf = (column: Column) => sum(column.tiles.map((tile) => tile.h));
const bandHeight = (band: Band) => heightOf(band.columns[0]!);
const leastWidth = (column: Column, least: Least) => Math.max(...column.tiles.map((tile) => least(tile.id).w));
const tiling = (bands: readonly Band[]): Tiling => ({ bands: tidy(bands) });

// One form for one picture: a band of one column holds one card, so two cards over the whole width are two bands.
function tidy(bands: readonly Band[]): Band[] {
  return bands.flatMap((band) => (band.columns.length === 1 ? band.columns[0]!.tiles.map((tile) => ({ columns: [{ w: COLUMNS, tiles: [tile] }] })) : [band]));
}

/** The cards as the grid draws them. Every cell of every row is covered once. */
export function boxes(layout: Tiling): TileBox[] {
  const out: TileBox[] = [];
  let y = 0;
  for (const band of layout.bands) {
    let x = 0;
    for (const column of band.columns) {
      let top = y;
      for (const tile of column.tiles) {
        out.push({ id: tile.id, x, y: top, w: column.w, h: tile.h });
        top += tile.h;
      }
      x += column.w;
    }
    y += bandHeight(band);
  }
  return out;
}

/** The tiling without a card: the card over it in its column takes its rows, else the one under; a column left empty
 * gives its width to the column before it, else the one after; a band left empty goes. */
export function without(layout: Tiling, id: string): Tiling {
  const bands = layout.bands.flatMap((band) => {
    if (!band.columns.some((column) => column.tiles.some((tile) => tile.id === id))) return [band];
    const columns: Column[] = [];
    let spare = 0;
    for (const column of band.columns) {
      const at = column.tiles.findIndex((tile) => tile.id === id);
      if (at < 0) {
        columns.push({ ...column, w: column.w + spare });
        spare = 0;
      } else if (column.tiles.length === 1) {
        if (columns.length > 0) columns[columns.length - 1] = { ...columns.at(-1)!, w: columns.at(-1)!.w + column.w };
        else spare = column.w;
      } else {
        const heir = at > 0 ? at - 1 : 1;
        const tiles = column.tiles.map((tile, index) => (index === heir ? { ...tile, h: tile.h + column.tiles[at]!.h } : tile)).filter((tile) => tile.id !== id);
        columns.push({ w: column.w + spare, tiles });
        spare = 0;
      }
    }
    return columns.length > 0 ? [{ columns }] : [];
  });
  return tiling(bands);
}

/** The tiling of the cards a person sees now: a card they do not see gives its room to its neighbours, as `without`. */
export function project(layout: Tiling, shown: ReadonlySet<string>): Tiling {
  return ids(layout).filter((id) => !shown.has(id)).reduce<Tiling>((tiling, id) => without(tiling, id), layout);
}

export const ids = (layout: Tiling): string[] => layout.bands.flatMap((band) => band.columns.flatMap((column) => column.tiles.map((tile) => tile.id)));

function find(layout: Tiling, id: string): Readonly<{ band: number; column: number; tile: number }> | null {
  for (const [band, item] of layout.bands.entries()) {
    for (const [column, stack] of item.columns.entries()) {
      const tile = stack.tiles.findIndex((entry) => entry.id === id);
      if (tile >= 0) return { band, column, tile };
    }
  }
  return null;
}

// A band made taller: the last card of each column takes the rows.
const taller = (band: Band, rows: number): Band => ({ columns: band.columns.map((column) => ({ ...column, tiles: column.tiles.map((tile, index) => (index === column.tiles.length - 1 ? { ...tile, h: tile.h + rows } : tile)) })) });

/**
 * Puts a card at a target. Null where it cannot stand there: the band has no width left for one more column, or the
 * column is narrower than the card's least width. Beside a card it takes up to half of that card's column, and more
 * from the band's other columns only when it needs it; over or under a card it takes up to half of that card's rows,
 * and the band grows only when both cannot keep their least height.
 */
export function drop(layout: Tiling, rules: readonly CardRule[], id: string, target: Target): Tiling | null {
  const least = leastBy(rules);
  const own = boxes(layout).find((box) => box.id === id);
  if (!own || target.card === id) return own ? layout : null;
  const rest = without(layout, id);
  const at = find(rest, target.card);
  if (!at) return null;
  const band = rest.bands[at.band]!;
  const need = least(id);
  const put = (bands: readonly Band[]) => tiling([...rest.bands.slice(0, at.band), ...bands, ...rest.bands.slice(at.band + 1)]);
  // Over or under the only column of a band is a band of its own.
  const side: Side = band.columns.length === 1 && (target.side === "top" || target.side === "bottom") ? (target.side === "top" ? "above" : "below") : target.side;

  if (side === "above" || side === "below") {
    const alone: Band = { columns: [{ w: COLUMNS, tiles: [{ id, h: Math.max(need.h, own.h) }] }] };
    return put(side === "above" ? [alone, band] : [band, alone]);
  }

  if (side === "left" || side === "right") {
    const slack = band.columns.map((column) => column.w - leastWidth(column, least));
    if (sum(slack) < need.w) return null;
    const widths = band.columns.map((column) => column.w);
    let give = Math.min(Math.max(need.w, Math.min(own.w, Math.floor(widths[at.column]! / 2))), slack[at.column]!);
    widths[at.column]! -= give;
    slack[at.column]! -= give;
    // The card's least width, from the columns that can best spare it.
    while (give < need.w) {
      const from = slack.indexOf(Math.max(...slack));
      widths[from]! -= 1;
      slack[from]! -= 1;
      give += 1;
    }
    const grown = bandHeight(band) < need.h ? taller(band, need.h - bandHeight(band)) : band;
    const columns = grown.columns.map((column, index) => ({ ...column, w: widths[index]! }));
    columns.splice(at.column + (side === "left" ? 0 : 1), 0, { w: give, tiles: [{ id, h: bandHeight(grown) }] });
    return put([{ columns }]);
  }

  const column = band.columns[at.column]!;
  if (column.w < need.w) return null;
  const host = column.tiles[at.tile]!;
  const spare = host.h - least(host.id).h;
  const give = Math.min(Math.max(need.h, Math.min(own.h, Math.floor(host.h / 2))), Math.max(0, spare));
  const short = Math.max(0, need.h - give);
  const tiles = column.tiles.flatMap((tile, index) => {
    if (index !== at.tile) return [tile];
    const mine = { id, h: give + short };
    const theirs = { ...tile, h: tile.h - give };
    return side === "top" ? [mine, theirs] : [theirs, mine];
  });
  const columns = band.columns.map((other, index) => (index === at.column ? { ...other, tiles } : short > 0 ? taller({ columns: [other] }, short).columns[0]! : other));
  return put([{ columns }]);
}

/**
 * Sizes a card by one edge: the wanted width moves the line between its column and the next one; the wanted height
 * moves the line under it, which is the next card's top or, for the last card of a column, the foot of the whole band.
 * Each line stops where a card on either side would go under its least size. The end column has no line to move.
 * With `shown`, the next column and the next card are the next ones this person sees.
 */
export function size(layout: Tiling, rules: readonly CardRule[], id: string, wanted: Readonly<{ w?: number; h?: number }>, shown?: ReadonlySet<string>): Tiling {
  const least = leastBy(rules);
  const at = find(layout, id);
  if (!at) return layout;
  let band = layout.bands[at.band]!;
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  const seen = (tile: Tile) => !shown || shown.has(tile.id);
  const beside = band.columns.findIndex((item, index) => index > at.column && item.tiles.some(seen));
  const next = band.columns[beside];
  if (wanted.w !== undefined && next) {
    const column = band.columns[at.column]!;
    const by = clamp(Math.round(wanted.w) - column.w, leastWidth(column, least) - column.w, next.w - leastWidth(next, least));
    band = { columns: band.columns.map((item, index) => (index === at.column ? { ...item, w: item.w + by } : index === beside ? { ...item, w: item.w - by } : item)) };
  }
  if (wanted.h !== undefined) {
    const column = band.columns[at.column]!;
    const tile = column.tiles[at.tile]!;
    const below = column.tiles.findIndex((entry, row) => row > at.tile && seen(entry));
    const under = column.tiles[below];
    if (under) {
      const by = clamp(Math.round(wanted.h) - tile.h, least(tile.id).h - tile.h, under.h - least(under.id).h);
      band = { columns: band.columns.map((item, index) => (index === at.column ? { ...item, tiles: item.tiles.map((entry, row) => (row === at.tile ? { ...entry, h: entry.h + by } : row === below ? { ...entry, h: entry.h - by } : entry)) } : item)) };
    } else {
      const floor = Math.max(...band.columns.map((item) => least(item.tiles.at(-1)!.id).h - item.tiles.at(-1)!.h));
      band = taller(band, Math.max(floor, Math.round(wanted.h) - tile.h));
    }
  }
  const bands = layout.bands.map((item, index) => (index === at.band ? band : item));
  return JSON.stringify(bands) === JSON.stringify(layout.bands) ? layout : tiling(bands);
}

/**
 * The targets a pointer means, nearest first: over a card, the edge it is nearest to (the outer sixth of a band's top
 * or foot means a band of its own); under the last band, a band at the end. Empty over the card in the hand.
 */
export function targetsAt(layout: Tiling, id: string, pointer: Pointer): Target[] {
  const drawn = boxes(layout);
  const over = drawn.find((box) => pointer.col >= box.x && pointer.col < box.x + box.w && pointer.row >= box.y && pointer.row < box.y + box.h);
  if (!over) {
    const last = layout.bands.at(-1)?.columns[0]?.tiles[0];
    const first = layout.bands[0]?.columns[0]?.tiles[0];
    if (!last || !first) return [];
    return pointer.row < 0 ? [{ card: first.id, side: "above" }] : [{ card: last.id, side: "below" }];
  }
  if (over.id === id) return [];
  const at = find(layout, over.id)!;
  const band = layout.bands[at.band]!;
  const column = band.columns[at.column]!;
  const u = (pointer.col - over.x) / over.w;
  const v = (pointer.row - over.y) / over.h;
  const sides: [Side, number][] = [["left", u], ["right", 1 - u], ["top", v], ["bottom", 1 - v]];
  sides.sort((a, b) => a[1] - b[1]);
  const out: Target[] = [];
  for (const [side, far] of sides) {
    if (side === "top" && at.tile === 0 && far < 1 / 6) out.push({ card: over.id, side: "above" });
    if (side === "bottom" && at.tile === column.tiles.length - 1 && far < 1 / 6) out.push({ card: over.id, side: "below" });
    out.push({ card: over.id, side });
  }
  // What always fits: a band of its own, on the nearer side.
  out.push({ card: over.id, side: v < 0.5 ? "above" : "below" });
  return out;
}

/**
 * The one answer to a drag: the tiling a drop at this pointer keeps. The preview draws `boxes(project(place(...)))`
 * and the drop keeps the same value, so the marker and the landing cannot differ. The targets are read against the
 * cards as they stood before the card was taken, so the answer does not depend on the path of the drag.
 */
export function place(layout: Tiling, rules: readonly CardRule[], shown: ReadonlySet<string>, id: string, pointer: Pointer): Tiling {
  for (const target of targetsAt(project(layout, shown), id, pointer)) {
    const next = drop(layout, rules, id, target);
    if (next) return next;
  }
  return layout;
}

/** A tiling from cards placed on the grid (the default layout, or a kept layout of version 1): bands where a row line
 * crosses no card, columns where a column line crosses no card in the band, then each column's cards from the top. */
export function fromPlaces(places: readonly TileBox[]): Tiling {
  const cut = <T>(items: readonly T[], start: (item: T) => number, end: (item: T) => number): T[][] => {
    const groups: T[][] = [];
    let reach = -Infinity;
    for (const item of [...items].sort((a, b) => start(a) - start(b))) {
      if (start(item) >= reach) groups.push([]);
      groups.at(-1)!.push(item);
      reach = Math.max(reach, end(item));
    }
    return groups;
  };
  const bands = cut(places, (box) => box.y, (box) => box.y + box.h).map((rows) => {
    const stacks = cut(rows, (box) => box.x, (box) => box.x + box.w).map((stack) => [...stack].sort((a, b) => a.y - b.y || a.x - b.x));
    const high = Math.max(...stacks.map((stack) => sum(stack.map((box) => box.h))));
    const edges = stacks.map((stack) => Math.min(...stack.map((box) => box.x)));
    const columns = stacks.map((stack, index) => {
      const w = (edges[index + 1] ?? COLUMNS) - (index === 0 ? 0 : edges[index]!);
      const tiles = stack.map((box, row) => ({ id: box.id, h: row === stack.length - 1 ? high - sum(stack.slice(0, -1).map((item) => item.h)) : box.h }));
      return { w, tiles };
    });
    return { columns };
  });
  return tiling(bands);
}

/** Why a value is no tiling, or null: for a kept or imported layout, and for the tests. */
export function unsound(layout: Tiling, rules: readonly CardRule[]): string | null {
  const least = leastBy(rules);
  const seen = new Set<string>();
  for (const band of layout.bands) {
    if (band.columns.length === 0 || sum(band.columns.map((column) => column.w)) !== COLUMNS) return "a band's columns do not add up to the grid";
    if (band.columns.length === 1 && band.columns[0]!.tiles.length !== 1) return "a band of one column holds more than one card";
    for (const column of band.columns) {
      if (column.tiles.length === 0 || heightOf(column) !== bandHeight(band)) return "a column is not as tall as its band";
      for (const tile of column.tiles) {
        if (seen.has(tile.id)) return "a card stands twice";
        seen.add(tile.id);
        if (!Number.isInteger(tile.h) || !Number.isInteger(column.w) || column.w < least(tile.id).w || tile.h < least(tile.id).h) return `${tile.id} is under its least size`;
      }
    }
  }
  return null;
}

/** The lines of a card that a person can move: across when a column they see stands after its own; down always. */
export function linesOf(layout: Tiling, id: string, shown: ReadonlySet<string>): Readonly<{ across: boolean; down: boolean }> {
  const at = find(layout, id);
  if (!at) return { across: false, down: false };
  return { across: layout.bands[at.band]!.columns.some((column, index) => index > at.column && column.tiles.some((tile) => shown.has(tile.id))), down: true };
}

/** Where a card stands: its band, its column in the band and its row in the column, with the counts of each. */
export function seatOf(layout: Tiling, id: string): Readonly<{ band: number; bands: number; column: number; columns: number; tile: number; tiles: number }> | null {
  const at = find(layout, id);
  if (!at) return null;
  const band = layout.bands[at.band]!;
  return { ...at, bands: layout.bands.length, columns: band.columns.length, tiles: band.columns[at.column]!.tiles.length };
}
