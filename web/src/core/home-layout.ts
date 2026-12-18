/*
 * The layout of a dashboard's cards (ADR-0128): where each card stands on a 12-column grid, and the moves a person
 * makes. Pure: no DOM and no storage of its own. Cards never overlap; a card stands under the cards above it in its
 * columns, so the space a moved card leaves closes upwards.
 */

export const COLUMNS = 12;
/** The least width of any card, in columns, and the least height, in rows. A card may ask for more (`CardRule`). */
export const MIN_W = 3;
export const MIN_H = 2;
/** The most rows a card takes. */
export const MAX_H = 12;
export const LAYOUT_VERSION = 1;

export type CardPlace = Readonly<{ id: string; x: number; y: number; w: number; h: number; hidden: boolean }>;
export type HomeLayout = Readonly<{ version: 1; cards: readonly CardPlace[] }>;
/** A card the panel knows: its default place, and the least size its content needs. */
export type CardRule = Readonly<{ id: string; x: number; y: number; w: number; h: number; minW?: number; minH?: number }>;
export type Direction = "left" | "right" | "up" | "down";

const sharesColumns = (a: CardPlace, b: CardPlace) => a.x < b.x + b.w && b.x < a.x + a.w;
const centre = (card: CardPlace) => card.y + card.h / 2;
const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
const leastOf = (rules: readonly CardRule[], id: string) => {
  const rule = rules.find((item) => item.id === id);
  return { w: rule?.minW ?? MIN_W, h: rule?.minH ?? MIN_H };
};

/** The card that keeps its say in a pack: where it sorts among the others, and first where two sort alike. */
type Lead = Readonly<{ id: string; key: number }>;

/**
 * Packs cards: in reading order (by centre; the lead by its own key), each stands under the cards already placed in
 * its columns. The order decides everything, so a moved card pushes down what it lands on and nothing overlaps.
 */
export function pack(cards: readonly CardPlace[], lead?: Lead): CardPlace[] {
  const key = (card: CardPlace) => (card.id === lead?.id ? lead.key : centre(card));
  const ordered = [...cards].sort((a, b) => key(a) - key(b) || Number(b.id === lead?.id) - Number(a.id === lead?.id) || a.y - b.y || a.x - b.x);
  const placed: CardPlace[] = [];
  for (const card of ordered) {
    const y = Math.max(0, ...placed.filter((other) => sharesColumns(other, card)).map((other) => other.y + other.h));
    placed.push({ ...card, y });
  }
  return placed;
}

/** The cards to draw, packed: those this person may see now (`shown`) and has not hidden, in reading order. */
export function arrange(layout: HomeLayout, shown: ReadonlySet<string>): CardPlace[] {
  return pack(layout.cards.filter((card) => shown.has(card.id) && !card.hidden)).sort((a, b) => a.y - b.y || a.x - b.x);
}

// Writes the drawn cards' new places back; a card that is not drawn keeps the place it had (ADR-0128).
function withPlaces(layout: HomeLayout, places: readonly CardPlace[]): HomeLayout {
  const next = new Map(places.map((card) => [card.id, card]));
  const cards = layout.cards.map((card) => next.get(card.id) ?? card);
  return cards.every((card, index) => samePlace(card, layout.cards[index]!)) ? layout : { version: LAYOUT_VERSION, cards };
}

const samePlace = (a: CardPlace, b: CardPlace) => a.id === b.id && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.hidden === b.hidden;

/** A drawn card on the grid, as the layout engine gives it. */
export type Box = Readonly<{ i: string; x: number; y: number; w: number; h: number; maxH?: number }>;

/**
 * Closes the holes the packing leaves, on the screen only: the layout keeps each card's own size (ADR-0128, owner
 * choice of 2026-12-18). First every card grows left while the whole column beside it is free, so the card on the right
 * of a hole takes it; then right, for a hole at the row's end; then down while the whole row under it is free, to the
 * foot of the grid. `keep` is the card the person last sized: it does not grow across if they set its width, nor down if
 * they set its height, so the size they chose is the size they see; it still closes a hole the other way.
 */
export type Kept = Readonly<{ id: string; across: boolean; down: boolean }>;

export function stretch<T extends Box>(boxes: readonly T[], keep?: Kept | null): T[] {
  const foot = boxes.reduce((most, box) => Math.max(most, box.y + box.h), 0);
  const taken = new Map<string, string>();
  const cell = (x: number, y: number) => `${x}:${y}`;
  const out = [...boxes];
  const cover = (box: Box) => {
    for (let x = box.x; x < box.x + box.w; x += 1) for (let y = box.y; y < box.y + box.h; y += 1) taken.set(cell(x, y), box.i);
  };
  out.forEach(cover);
  const free = (x: number, y: number) => x >= 0 && x < COLUMNS && !taken.has(cell(x, y));
  const rows = (box: Box) => Array.from({ length: box.h }, (_, row) => box.y + row);
  const columns = (box: Box) => Array.from({ length: box.w }, (_, col) => box.x + col);
  const order = [...out.keys()].sort((a, b) => out[a]!.y - out[b]!.y || out[a]!.x - out[b]!.x);
  const grow = (index: number, across: boolean, change: (box: T) => T | null) => {
    let box = out[index]!;
    if (box.i === keep?.id && (across ? keep.across : keep.down)) return;
    for (let next = change(box); next; next = change(box)) box = next;
    out[index] = box;
    cover(box);
  };
  for (const index of order) grow(index, true, (box) => (rows(box).every((y) => free(box.x - 1, y)) ? { ...box, x: box.x - 1, w: box.w + 1 } : null));
  for (const index of order) grow(index, true, (box) => (rows(box).every((y) => free(box.x + box.w, y)) ? { ...box, w: box.w + 1 } : null));
  for (const index of order) {
    grow(index, false, (box) => (box.y + box.h < foot && box.h < (box.maxH ?? Infinity) && columns(box).every((x) => free(x, box.y + box.h)) ? { ...box, h: box.h + 1 } : null));
  }
  return out;
}

/**
 * A drag that may fit its card into a free gap: the pointer's place on the grid in columns and rows, the cards as the
 * grid draws them without the card in the hand, and the card's least width.
 */
export type Fit = Readonly<{ pointer: Readonly<{ col: number; row: number }>; others: readonly Box[]; least: number }>;

/**
 * The free gap under the pointer that the card fits by taking its width: the run of free columns in the pointer's row,
 * from the highest row where the whole run is free. Null where the pointer is over a card, where the card fits as it
 * is, or where the run is narrower than the card's least width.
 */
export function gapAt(fit: Fit, width: number): Readonly<{ x: number; y: number; w: number }> | null {
  const col = Math.floor(fit.pointer.col);
  const row = Math.floor(fit.pointer.row);
  if (col < 0 || col >= COLUMNS || row < 0) return null;
  const taken = (c: number, r: number) => fit.others.some((box) => c >= box.x && c < box.x + box.w && r >= box.y && r < box.y + box.h);
  if (taken(col, row)) return null;
  let start = col;
  while (start > 0 && !taken(start - 1, row)) start -= 1;
  let end = col + 1;
  while (end < COLUMNS && !taken(end, row)) end += 1;
  const w = end - start;
  // A run as wide as the card is no gap: the card moves there at its own width.
  if (w >= width || w < fit.least) return null;
  let top = row;
  while (top > 0 && Array.from({ length: w }, (_, index) => start + index).every((c) => !taken(c, top - 1))) top -= 1;
  return { x: start, y: top, w };
}

/**
 * Moves a card to a column and a row, or into the free gap under the pointer. It takes that place; a card it lands on
 * goes under it. Moving down it passes a
 * card when its bottom edge crosses that card's middle, moving up when its top edge does.
 */
export function move(layout: HomeLayout, shown: ReadonlySet<string>, id: string, x: number, y: number, fit?: Fit): HomeLayout {
  const places = arrange(layout, shown);
  const card = places.find((item) => item.id === id);
  if (!card) return layout;
  // Dropped into a free gap narrower than itself, a card takes the gap's width; elsewhere it keeps its own.
  const gap = fit ? gapAt(fit, card.w) : null;
  const moved = gap ? { ...card, ...gap } : { ...card, x: clamp(Math.round(x), 0, COLUMNS - card.w), y: Math.max(0, Math.round(y)) };
  let key = centre(moved);
  if (moved.y > card.y) key = moved.y + moved.h;
  if (moved.y < card.y) key = moved.y;
  return withPlaces(layout, pack(places.map((item) => (item.id === id ? moved : item)), { id, key }));
}

/** Resizes a card from its top-left corner: it keeps its place, and the cards it now covers go under it. */
export function resize(layout: HomeLayout, shown: ReadonlySet<string>, rules: readonly CardRule[], id: string, w: number, h: number): HomeLayout {
  const places = arrange(layout, shown);
  const card = places.find((item) => item.id === id);
  if (!card) return layout;
  const least = leastOf(rules, id);
  const sized = { ...card, w: clamp(Math.round(w), least.w, COLUMNS - card.x), h: clamp(Math.round(h), least.h, MAX_H) };
  return withPlaces(layout, pack(places.map((item) => (item.id === id ? sized : item)), { id, key: sized.y }));
}

/** One keyboard move: a column left or right, or past the next card above or below. The same layout when it cannot. */
export function step(layout: HomeLayout, shown: ReadonlySet<string>, id: string, direction: Direction): HomeLayout {
  const places = arrange(layout, shown);
  const card = places.find((item) => item.id === id);
  if (!card) return layout;
  if (direction === "left" || direction === "right") return move(layout, shown, id, card.x + (direction === "left" ? -1 : 1), card.y);
  const column = places.filter((other) => other.id !== id && sharesColumns(other, card));
  if (direction === "down") {
    const next = column.filter((other) => other.y >= card.y + card.h).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    return next ? move(layout, shown, id, card.x, Math.floor(centre(next) - card.h) + 1) : layout;
  }
  const previous = column.filter((other) => other.y + other.h <= card.y).sort((a, b) => b.y + b.h - (a.y + a.h) || a.x - b.x)[0];
  return previous ? move(layout, shown, id, card.x, Math.ceil(centre(previous)) - 1) : layout;
}

/** Hides a card, or shows it again at the end of the layout. */
export function setHidden(layout: HomeLayout, id: string, hidden: boolean): HomeLayout {
  const foot = Math.max(0, ...layout.cards.filter((card) => !card.hidden).map((card) => card.y + card.h));
  return { version: LAYOUT_VERSION, cards: layout.cards.map((card) => (card.id === id ? { ...card, hidden, y: hidden ? card.y : foot } : card)) };
}

/** The default layout: every card at its rule's place. */
export function defaultLayout(rules: readonly CardRule[]): HomeLayout {
  return { version: LAYOUT_VERSION, cards: pack(rules.map(({ id, x, y, w, h }) => ({ id, x, y, w, h, hidden: false }))) };
}

/**
 * A stored layout against the cards the panel knows now: a card it no longer has is dropped, and a card new to the
 * panel goes to the end at its default size. Without a stored layout, the default.
 */
export function merge(stored: HomeLayout | null, rules: readonly CardRule[]): HomeLayout {
  if (stored === null) return defaultLayout(rules);
  const kept = stored.cards.filter((card) => rules.some((rule) => rule.id === card.id));
  let foot = Math.max(0, ...kept.map((card) => card.y + card.h));
  const added = rules.filter((rule) => !kept.some((card) => card.id === rule.id)).map((rule) => {
    const card = { id: rule.id, x: rule.x, y: foot, w: rule.w, h: rule.h, hidden: false };
    foot += rule.h;
    return card;
  });
  return { version: LAYOUT_VERSION, cards: [...kept, ...added] };
}

const isWhole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/**
 * Reads a layout from parsed JSON (storage, or an imported file). Null when it does not pass: another version, a
 * shape that is not a layout, a card off the grid or under its least size, or one card twice.
 */
export function parseLayout(value: unknown, rules: readonly CardRule[]): HomeLayout | null {
  if (value === null || typeof value !== "object") return null;
  const { version, cards } = value as Record<string, unknown>;
  if (version !== LAYOUT_VERSION || !Array.isArray(cards) || cards.length > 64) return null;
  const seen = new Set<string>();
  const read: CardPlace[] = [];
  for (const item of cards as unknown[]) {
    if (item === null || typeof item !== "object") return null;
    const { id, x, y, w, h, hidden } = item as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof hidden !== "boolean") return null;
    if (!isWhole(x) || !isWhole(y) || !isWhole(w) || !isWhole(h)) return null;
    const least = leastOf(rules, id);
    if (x < 0 || y < 0 || y > 1000 || w < least.w || x + w > COLUMNS || h < least.h || h > MAX_H) return null;
    seen.add(id);
    read.push({ id, x, y, w, h, hidden });
  }
  return { version: LAYOUT_VERSION, cards: read };
}

/** A layout as its file and its stored value: JSON, version 1, camelCase. */
export function serialiseLayout(layout: HomeLayout, space?: number): string {
  return JSON.stringify({ version: layout.version, cards: layout.cards.map(({ id, x, y, w, h, hidden }) => ({ id, x, y, w, h, hidden })) }, null, space);
}

/** Reads a layout from text. Null when the text is no JSON or no layout. */
export function readLayoutText(text: string, rules: readonly CardRule[]): HomeLayout | null {
  try {
    return parseLayout(JSON.parse(text), rules);
  } catch {
    return null;
  }
}

/** The one builder of the storage key: one layout for each identity in each browser. */
export function layoutKey(identityId: string): string {
  return `spawnpoint.homeLayout.v1.${identityId}`;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The stored layout of an identity, merged with the cards the panel knows; the default when none passes. */
export function loadLayout(store: Store | null, identityId: string, rules: readonly CardRule[]): HomeLayout {
  let text: string | null = null;
  try {
    text = store?.getItem(layoutKey(identityId)) ?? null;
  } catch {
    text = null;
  }
  return merge(text === null ? null : readLayoutText(text, rules), rules);
}

/** Keeps a layout; a layout equal to the default is not kept, so a later default reaches this person. */
export function saveLayout(store: Store | null, identityId: string, layout: HomeLayout, rules: readonly CardRule[]): void {
  try {
    if (serialiseLayout(layout) === serialiseLayout(defaultLayout(rules))) store?.removeItem(layoutKey(identityId));
    else store?.setItem(layoutKey(identityId), serialiseLayout(layout));
  } catch {
    // A browser that refuses storage keeps the layout for this visit only.
  }
}
