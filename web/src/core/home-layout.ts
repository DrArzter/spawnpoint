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

/** `fixed`: the person set this card's width, so the grid never stretches it sideways into a hole. */
export type CardPlace = Readonly<{ id: string; x: number; y: number; w: number; h: number; hidden: boolean; fixed?: boolean }>;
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

/**
 * How many rows each drawn card takes: its own, and the free rows under it down to the next card in its columns or
 * the foot of the grid, so the grid shows no hole (owner rule: no empty space).
 */
export function fillRows(places: readonly CardPlace[]): ReadonlyMap<string, number> {
  const foot = Math.max(0, ...places.map((card) => card.y + card.h));
  return new Map(places.map((card) => {
    const below = places.filter((other) => other.id !== card.id && sharesColumns(other, card) && other.y >= card.y + card.h).map((other) => other.y);
    return [card.id, Math.min(foot, ...below) - card.y];
  }));
}

/** Where a drawn card stands on the grid: its place grown into the free cells around it. */
export type Drawn = Readonly<{ x: number; y: number; w: number; h: number }>;

/**
 * Where each card is drawn, so the grid shows no hole (owner rule: no empty space). First each card fills the free
 * rows under it (`fillRows`). Then a card next to a hole stretches into it: up, left or right, a whole line of free
 * cells at a time, until no card can grow. A card whose width the person set grows only up and down. Only the drawing grows; the stored place stays as the person left it.
 */
export function fill(places: readonly CardPlace[]): ReadonlyMap<string, Drawn> {
  const rows = fillRows(places);
  const drawn = new Map<string, { x: number; y: number; w: number; h: number }>(
    places.map((card) => [card.id, { x: card.x, y: card.y, w: card.w, h: rows.get(card.id) ?? card.h }]),
  );
  const free = (id: string, x0: number, x1: number, y0: number, y1: number) => {
    if (x0 < 0 || x1 > COLUMNS || y0 < 0) return false;
    for (const [other, box] of drawn) {
      if (other !== id && x0 < box.x + box.w && box.x < x1 && y0 < box.y + box.h && box.y < y1) return false;
    }
    return true;
  };
  const fixed = new Set(places.filter((card) => card.fixed).map((card) => card.id));
  // In reading order, so the same layout always fills the same way.
  const order = [...places].sort((a, b) => a.y - b.y || a.x - b.x).map((card) => card.id);
  let grew = true;
  while (grew) {
    grew = false;
    for (const id of order) {
      const box = drawn.get(id)!;
      if (free(id, box.x, box.x + box.w, box.y - 1, box.y)) { box.y -= 1; box.h += 1; grew = true; }
      if (fixed.has(id)) continue;
      if (free(id, box.x - 1, box.x, box.y, box.y + box.h)) { box.x -= 1; box.w += 1; grew = true; }
      if (free(id, box.x + box.w, box.x + box.w + 1, box.y, box.y + box.h)) { box.w += 1; grew = true; }
    }
  }
  return drawn;
}

// Writes the drawn cards' new places back; a card that is not drawn keeps the place it had (ADR-0128).
function withPlaces(layout: HomeLayout, places: readonly CardPlace[]): HomeLayout {
  const next = new Map(places.map((card) => [card.id, card]));
  const cards = layout.cards.map((card) => next.get(card.id) ?? card);
  return cards.every((card, index) => samePlace(card, layout.cards[index]!)) ? layout : { version: LAYOUT_VERSION, cards };
}

const samePlace = (a: CardPlace, b: CardPlace) => a.id === b.id && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.hidden === b.hidden && Boolean(a.fixed) === Boolean(b.fixed);

/** A drag that may fit its card into a free gap: the pointer's place on the grid, in columns and rows. */
export type Fit = Readonly<{ rules: readonly CardRule[]; pointer: Readonly<{ col: number; row: number }> }>;

/**
 * The free gap under the pointer, beside the other cards, that the card fits by taking its width: the run of free
 * columns in the pointer's row, from the highest row where the whole run is free. Null where the pointer is over a
 * card, where the card fits as it is, or where the run is narrower than the card's least width.
 */
export function gapAt(others: readonly CardPlace[], pointer: Fit["pointer"], width: number, least: number): Readonly<{ x: number; y: number; w: number }> | null {
  const col = Math.floor(pointer.col);
  const row = Math.floor(pointer.row);
  if (col < 0 || col >= COLUMNS || row < 0) return null;
  const taken = (c: number, r: number) => others.some((card) => c >= card.x && c < card.x + card.w && r >= card.y && r < card.y + card.h);
  if (taken(col, row)) return null;
  let start = col;
  while (start > 0 && !taken(start - 1, row)) start -= 1;
  let end = col + 1;
  while (end < COLUMNS && !taken(end, row)) end += 1;
  const w = end - start;
  // A run as wide as the card is no gap: the card moves there at its own width.
  if (w >= width || w < least) return null;
  let top = row;
  while (top > 0 && Array.from({ length: w }, (_, index) => start + index).every((c) => !taken(c, top - 1))) top -= 1;
  return { x: start, y: top, w };
}

/**
 * A card dropped at the left or right third of another card shares that card's row: it takes that side, as wide as
 * it is or as the other card can give down to its least width, and the other card keeps the rest. Null where the
 * pointer is over no card, over a card's middle, or where the two cannot both keep their least widths.
 */
function splitAt(others: readonly CardPlace[], card: CardPlace, fit: Fit): ReadonlyMap<string, CardPlace> | null {
  const { col, row } = fit.pointer;
  const target = others.find((other) => col >= other.x && col < other.x + other.w && row >= other.y && row < other.y + other.h);
  if (!target) return null;
  const zone = Math.max(1, target.w / 3);
  const side = col < target.x + zone ? "left" : col >= target.x + target.w - zone ? "right" : null;
  if (side === null) return null;
  const width = Math.min(card.w, target.w - leastOf(fit.rules, target.id).w);
  if (width < leastOf(fit.rules, card.id).w) return null;
  const rest = target.w - width;
  const moved = { ...card, y: target.y, w: width, x: side === "left" ? target.x : target.x + rest };
  const kept = { ...target, w: rest, x: side === "left" ? target.x + width : target.x };
  return new Map([[card.id, moved], [target.id, kept]]);
}

const overlaps = (a: CardPlace, b: CardPlace) => sharesColumns(a, b) && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * A card moved along a row: the cards it lands on whose tops stand on its row (one row either way) step aside in that
 * row, to the nearest free columns, narrower down to their least width where they must. A card it covers lower down
 * is pushed down as before. Null where no card's top stands on its row, or where one finds no room; then the move
 * pushes them all down instead.
 */
function sideways(others: readonly CardPlace[], moved: CardPlace, least: (id: string) => number): CardPlace[] | null {
  const covered = others.filter((other) => overlaps(other, moved));
  const hit = covered.filter((other) => Math.abs(other.y - moved.y) <= 1);
  if (hit.length === 0) return null;
  const below = covered.filter((other) => !hit.includes(other));
  // The cards pushed down are no obstacle here: the pack puts them under the moved card.
  const placed: CardPlace[] = [moved, ...others.filter((other) => !covered.includes(other))];
  const fits = (box: CardPlace) => !placed.some((other) => overlaps(other, box));
  for (const card of [...hit].sort((a, b) => a.x - b.x)) {
    let best: CardPlace | null = null;
    // The widest the card can stand, from its own width down to its least, at the column nearest its own.
    for (let w = card.w; w >= Math.min(card.w, least(card.id)) && best === null; w -= 1) {
      for (let x = 0; x + w <= COLUMNS; x += 1) {
        const box = { ...card, x, w };
        if (fits(box) && (best === null || Math.abs(x - card.x) < Math.abs(best.x - card.x))) best = box;
      }
    }
    if (best === null) return null;
    placed.push(best);
  }
  return [...placed.slice(1), ...below];
}

/**
 * Moves a card to a column and a row. It takes that place; a card it lands on goes under it. Moving down it passes a
 * card when its bottom edge crosses that card's middle, moving up when its top edge does.
 */
export function move(layout: HomeLayout, shown: ReadonlySet<string>, id: string, x: number, y: number, fit?: Fit): HomeLayout {
  const places = arrange(layout, shown);
  const card = places.find((item) => item.id === id);
  if (!card) return layout;
  const gap = fit ? gapAt(places.filter((item) => item.id !== id), fit.pointer, card.w, leastOf(fit.rules, id).w) : null;
  const moved = gap ? { ...card, ...gap } : { ...card, x: clamp(Math.round(x), 0, COLUMNS - card.w), y: Math.max(0, Math.round(y)) };
  // Along its own row a card swaps with what it lands on. From another row, dropped at a card's left or right third,
  // it shares that card's row; elsewhere it pushes down.
  if (!gap && Math.abs(card.y - moved.y) <= 1) {
    const aside = sideways(places.filter((item) => item.id !== id), moved, (other) => leastOf(fit?.rules ?? [], other).w);
    if (aside) return withPlaces(layout, pack([...aside, moved], { id, key: moved.y }));
  }
  const split = gap || !fit ? null : splitAt(places.filter((item) => item.id !== id), card, fit);
  if (split) return withPlaces(layout, pack(places.map((item) => split.get(item.id) ?? item), { id, key: split.get(id)!.y }));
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
  const width = clamp(Math.round(w), least.w, COLUMNS - card.x);
  const sized = { ...card, w: width, h: clamp(Math.round(h), least.h, MAX_H), fixed: width !== card.w ? true : card.fixed };
  const right = card.x + card.w;
  const edge = sized.x + sized.w;
  // The cards that stand against its right edge on its row share the width with it: they take what it gives up, and
  // give what it takes down to their least width; past that the pack puts them under it.
  const neighbour = (other: CardPlace) => other.id !== id && other.x === right && Math.abs(other.y - card.y) <= 1 && other.y < card.y + card.h && card.y < other.y + other.h;
  const next = places.map((item) => {
    if (item.id === id) return sized;
    if (!neighbour(item) || edge === right) return item;
    const narrowed = item.x + item.w - edge;
    return narrowed >= leastOf(rules, item.id).w ? { ...item, x: edge, w: narrowed } : item;
  });
  return withPlaces(layout, pack(next, { id, key: sized.y }));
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
    const { id, x, y, w, h, hidden, fixed } = item as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof hidden !== "boolean") return null;
    if (fixed !== undefined && typeof fixed !== "boolean") return null;
    if (!isWhole(x) || !isWhole(y) || !isWhole(w) || !isWhole(h)) return null;
    const least = leastOf(rules, id);
    if (x < 0 || y < 0 || y > 1000 || w < least.w || x + w > COLUMNS || h < least.h || h > MAX_H) return null;
    seen.add(id);
    read.push(fixed ? { id, x, y, w, h, hidden, fixed } : { id, x, y, w, h, hidden });
  }
  return { version: LAYOUT_VERSION, cards: read };
}

/** A layout as its file and its stored value: JSON, version 1, camelCase. */
export function serialiseLayout(layout: HomeLayout, space?: number): string {
  return JSON.stringify({ version: layout.version, cards: layout.cards.map(({ id, x, y, w, h, hidden, fixed }) => (fixed ? { id, x, y, w, h, hidden, fixed } : { id, x, y, w, h, hidden })) }, null, space);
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
