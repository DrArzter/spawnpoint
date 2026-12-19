/*
 * The layout of a dashboard a person keeps (ADR-0128): the tiling of the cards they see (`home-tiles.ts`) and the
 * cards they hid. It is read from the browser's storage and from a file, and written back. Pure but for the store it
 * is handed.
 */

import { boxes, COLUMNS, drop, fromPlaces, ids, MIN_H, MIN_W, project, seatOf, unsound, without, type Band, type CardRule, type Side, type TileBox, type Tiling } from "./home-tiles";

export const LAYOUT_VERSION = 2;

export type HomeLayout = Readonly<{ version: 2; bands: readonly Band[]; hidden: readonly string[] }>;
export type Direction = "left" | "right" | "up" | "down";

const leastHeight = (rules: readonly CardRule[], id: string) => rules.find((rule) => rule.id === id)?.minH ?? MIN_H;
const alone = (id: string, h: number): Band => ({ columns: [{ w: COLUMNS, tiles: [{ id, h }] }] });

/** The layout with another tiling; the same layout when the tiling is the one it holds. */
export function withTiling(layout: HomeLayout, next: Tiling): HomeLayout {
  return next.bands === layout.bands ? layout : { version: LAYOUT_VERSION, bands: next.bands, hidden: layout.hidden };
}

/** The cards to draw: the tiling of those this person may see now (`shown`). */
export function arrange(layout: HomeLayout, shown: ReadonlySet<string>): TileBox[] {
  return boxes(project(layout, shown));
}

/** The default layout: every card at its rule's place; rules that are no tiling give one band a card. */
export function defaultLayout(rules: readonly CardRule[]): HomeLayout {
  const read = fromPlaces(rules.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })));
  const bands = unsound(read, rules) === null ? read.bands : rules.map((rule) => alone(rule.id, Math.max(rule.h, leastHeight(rules, rule.id))));
  return { version: LAYOUT_VERSION, bands, hidden: [] };
}

/** Hides a card: its neighbours take its room. Or shows it again, as a band at the end at its default height. */
export function setHidden(layout: HomeLayout, rules: readonly CardRule[], id: string, hidden: boolean): HomeLayout {
  if (hidden) {
    if (!ids(layout).includes(id)) return layout;
    return { version: LAYOUT_VERSION, bands: without(layout, id).bands, hidden: [...layout.hidden, id] };
  }
  if (!layout.hidden.includes(id)) return layout;
  const rule = rules.find((item) => item.id === id);
  return { version: LAYOUT_VERSION, bands: [...layout.bands, alone(id, Math.max(rule?.h ?? MIN_H, leastHeight(rules, id)))], hidden: layout.hidden.filter((item) => item !== id) };
}

/**
 * One keyboard move, to the neighbour on that side: across, beside the next column's card; up and down, past the next
 * card of its column, then out of its band into a band of its own, then past the next band. A card that is a band of
 * its own goes across into the band above it (the band under it when it is the first). The same layout when it cannot.
 */
export function step(layout: HomeLayout, rules: readonly CardRule[], shown: ReadonlySet<string>, id: string, direction: Direction): HomeLayout {
  const seen = project(layout, shown);
  const seat = seatOf(seen, id);
  if (!seat) return layout;
  const band = seen.bands[seat.band]!;
  const first = (item: Band | undefined, end = false) => (end ? item?.columns.at(-1) : item?.columns[0])?.tiles[0]?.id;
  let target: Readonly<{ card: string | undefined; side: Side }> | null = null;
  if (direction === "left" || direction === "right") {
    const left = direction === "left";
    if (seat.columns > 1) target = { card: band.columns[seat.column + (left ? -1 : 1)]?.tiles[0]?.id, side: direction };
    else target = { card: first(seen.bands[seat.band - 1] ?? seen.bands[seat.band + 1], !left), side: direction };
  } else {
    const up = direction === "up";
    const column = band.columns[seat.column]!;
    const next = column.tiles[seat.tile + (up ? -1 : 1)]?.id;
    if (next) target = { card: next, side: up ? "top" : "bottom" };
    else if (seat.columns > 1) target = { card: band.columns.find((_, index) => index !== seat.column)?.tiles[0]?.id, side: up ? "above" : "below" };
    else target = { card: first(seen.bands[seat.band + (up ? -1 : 1)]), side: up ? "above" : "below" };
  }
  if (!target?.card) return layout;
  const next = drop(layout, rules, id, { card: target.card, side: target.side });
  return next ? withTiling(layout, next) : layout;
}

/**
 * A kept layout against the cards the panel knows now: a card it no longer has is dropped, and a card new to the
 * panel is a band at the end at its default height. Without a kept layout, the default.
 */
export function merge(stored: HomeLayout | null, rules: readonly CardRule[]): HomeLayout {
  if (stored === null) return defaultLayout(rules);
  const known = new Set(rules.map((rule) => rule.id));
  const kept = project(stored, known);
  const hidden = stored.hidden.filter((id) => known.has(id));
  const placed = new Set([...ids(kept), ...hidden]);
  const added = rules.filter((rule) => !placed.has(rule.id)).map((rule) => alone(rule.id, Math.max(rule.h, leastHeight(rules, rule.id))));
  if (added.length === 0 && kept.bands === stored.bands && hidden.length === stored.hidden.length) return stored;
  return { version: LAYOUT_VERSION, bands: [...kept.bands, ...added], hidden };
}

const isWhole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object";
/** The most cards, and the most rows of one card, a kept value may name. */
const MOST_CARDS = 64;
const MOST_ROWS = 200;

// Version 1 kept each card's box on a free grid, and drew it another way. Its boxes are read as a tiling.
function parseBoxes(cards: unknown, rules: readonly CardRule[]): HomeLayout | null {
  if (!Array.isArray(cards) || cards.length > MOST_CARDS) return null;
  const seen = new Set<string>();
  const places: TileBox[] = [];
  const hidden: string[] = [];
  for (const item of cards as unknown[]) {
    if (!isRecord(item)) return null;
    const { id, x, y, w, h, hidden: off } = item;
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof off !== "boolean") return null;
    if (!isWhole(x) || !isWhole(y) || !isWhole(w) || !isWhole(h)) return null;
    if (x < 0 || y < 0 || y > 1000 || w < MIN_W || x + w > COLUMNS || h < leastHeight(rules, id) || h > MOST_ROWS) return null;
    seen.add(id);
    if (off) hidden.push(id);
    else places.push({ id, x, y, w, h });
  }
  const read = fromPlaces(places);
  return unsound(read, rules) === null ? { version: LAYOUT_VERSION, bands: read.bands, hidden } : null;
}

function parseBands(bands: unknown, hidden: unknown, rules: readonly CardRule[]): HomeLayout | null {
  if (!Array.isArray(bands) || bands.length > MOST_CARDS || !Array.isArray(hidden) || hidden.length > MOST_CARDS) return null;
  const read: Band[] = [];
  let count = 0;
  for (const band of bands as unknown[]) {
    if (!isRecord(band) || !Array.isArray(band.columns)) return null;
    const columns = [];
    for (const column of band.columns as unknown[]) {
      if (!isRecord(column) || !isWhole(column.w) || !Array.isArray(column.tiles)) return null;
      const tiles = [];
      for (const tile of column.tiles as unknown[]) {
        if (!isRecord(tile) || typeof tile.id !== "string" || tile.id === "" || !isWhole(tile.h) || tile.h > MOST_ROWS) return null;
        if ((count += 1) > MOST_CARDS) return null;
        tiles.push({ id: tile.id, h: tile.h });
      }
      columns.push({ w: column.w, tiles });
    }
    read.push({ columns });
  }
  if (unsound({ bands: read }, rules) !== null) return null;
  const placed = new Set(ids({ bands: read }));
  const off = new Set<string>();
  for (const id of hidden as unknown[]) {
    if (typeof id !== "string" || id === "" || placed.has(id) || off.has(id)) return null;
    off.add(id);
  }
  return { version: LAYOUT_VERSION, bands: read, hidden: [...off] };
}

/**
 * Reads a layout from parsed JSON (storage, or an imported file), of this version or of version 1. Null when it does
 * not pass: another version, a shape that is no layout, a tiling with a hole or a card under its least size, or one
 * card twice.
 */
export function parseLayout(value: unknown, rules: readonly CardRule[]): HomeLayout | null {
  if (!isRecord(value)) return null;
  if (value.version === 1) return parseBoxes(value.cards, rules);
  if (value.version === LAYOUT_VERSION) return parseBands(value.bands, value.hidden, rules);
  return null;
}

/** A layout as its file and its stored value: JSON, version 2, camelCase. */
export function serialiseLayout(layout: HomeLayout, space?: number): string {
  const bands = layout.bands.map((band) => ({ columns: band.columns.map((column) => ({ w: column.w, tiles: column.tiles.map(({ id, h }) => ({ id, h })) })) }));
  return JSON.stringify({ version: layout.version, bands, hidden: layout.hidden }, null, space);
}

/** Reads a layout from text. Null when the text is no JSON or no layout. */
export function readLayoutText(text: string, rules: readonly CardRule[]): HomeLayout | null {
  try {
    return parseLayout(JSON.parse(text), rules);
  } catch {
    return null;
  }
}

/** The one builder of the storage key: one layout for each identity in each browser, under its version. */
export function layoutKey(identityId: string, version: 1 | 2 = LAYOUT_VERSION): string {
  return `spawnpoint.homeLayout.v${version}.${identityId}`;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The kept layout of an identity, merged with the cards the panel knows: this version's value, else version 1's read
 * as a tiling, else the default. A value that does not pass counts as none.
 */
export function loadLayout(store: Store | null, identityId: string, rules: readonly CardRule[]): HomeLayout {
  const read = (version: 1 | 2) => {
    try {
      const text = store?.getItem(layoutKey(identityId, version)) ?? null;
      return text === null ? null : readLayoutText(text, rules);
    } catch {
      return null;
    }
  };
  return merge(read(2) ?? read(1), rules);
}

/**
 * Keeps a layout; a layout equal to the default is not kept, so a later default reaches this person. Version 1's value
 * goes, so a reset does not bring it back.
 */
export function saveLayout(store: Store | null, identityId: string, layout: HomeLayout, rules: readonly CardRule[]): void {
  try {
    store?.removeItem(layoutKey(identityId, 1));
    if (serialiseLayout(layout) === serialiseLayout(defaultLayout(rules))) store?.removeItem(layoutKey(identityId));
    else store?.setItem(layoutKey(identityId), serialiseLayout(layout));
  } catch {
    // A browser that refuses storage keeps the layout for this visit only.
  }
}
