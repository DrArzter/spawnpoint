// Where a popover (a menu or a tooltip) goes against the element it belongs
// to, and where its tail points. One rule for every popover in both skins:
// the caller chooses a side and an alignment; the popover keeps a gap from
// its anchor, flips to the other side when its own does not fit, stays on the
// screen, and its tail points at the middle of the anchor wherever it lands.

export type Side = "top" | "bottom" | "left" | "right";
export type Align = "start" | "center" | "end";

export type Box = Readonly<{ left: number; top: number; width: number; height: number }>;

export type PlacementRequest = Readonly<{
  anchor: Box;
  popover: Readonly<{ width: number; height: number }>;
  side: Side;
  align: Align;
  /** The space the screen offers: the viewport, less anything fixed over it, such as the top bar. */
  bounds: Box;
}>;

export type Placement = Readonly<{
  left: number;
  top: number;
  side: Side;
  /** Where the tail sits along the edge that faces the anchor, from that edge's start. */
  tail: number;
}>;

/** Between the anchor and the tip of the tail. */
export const POPOVER_GAP = 10;
/** Between a popover and the edge of the screen. */
export const POPOVER_MARGIN = 8;
/** The closest the tail comes to a corner, so it never leaves a rounded edge. */
const TAIL_INSET = 14;

const OPPOSITE: Readonly<Record<Side, Side>> = { top: "bottom", bottom: "top", left: "right", right: "left" };

const vertical = (side: Side) => side === "top" || side === "bottom";

/** Room on each side of the anchor, inside the bounds. */
function room(anchor: Box, bounds: Box): Readonly<Record<Side, number>> {
  return {
    top: anchor.top - bounds.top,
    bottom: bounds.top + bounds.height - (anchor.top + anchor.height),
    left: anchor.left - bounds.left,
    right: bounds.left + bounds.width - (anchor.left + anchor.width),
  };
}

/** Whether the popover fits on `side` with its gap and the screen margin. */
function fits(request: PlacementRequest, side: Side): boolean {
  const need = (vertical(side) ? request.popover.height : request.popover.width) + POPOVER_GAP + POPOVER_MARGIN;
  return room(request.anchor, request.bounds)[side] >= need;
}

function chooseSide(request: PlacementRequest): Side {
  const space = room(request.anchor, request.bounds);
  const preferred = request.side;
  if (fits(request, preferred)) return preferred;
  const other = OPPOSITE[preferred];
  if (fits(request, other)) return other;
  return space[other] > space[preferred] ? other : preferred;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

function alignedStart(align: Align, anchorStart: number, anchorSize: number, size: number): number {
  if (align === "start") return anchorStart;
  return align === "end" ? anchorStart + anchorSize - size : anchorStart + anchorSize / 2 - size / 2;
}

// The popover's offset along the side axis: past the anchor on the chosen side.
function mainOffset(side: Side, anchor: Box, popover: Readonly<{ width: number; height: number }>): number {
  if (side === "top") return anchor.top - POPOVER_GAP - popover.height;
  if (side === "bottom") return anchor.top + anchor.height + POPOVER_GAP;
  return side === "left" ? anchor.left - POPOVER_GAP - popover.width : anchor.left + anchor.width + POPOVER_GAP;
}

function placeOn(request: PlacementRequest, side: Side, align: Align): Placement {
  const { anchor, popover, bounds } = request;
  const along = vertical(side);
  const anchorStart = along ? anchor.left : anchor.top;
  const anchorSize = along ? anchor.width : anchor.height;
  const size = along ? popover.width : popover.height;
  const boundsStart = (along ? bounds.left : bounds.top) + POPOVER_MARGIN;
  const boundsEnd = (along ? bounds.left + bounds.width : bounds.top + bounds.height) - POPOVER_MARGIN - size;
  const cross = clamp(alignedStart(align, anchorStart, anchorSize, size), boundsStart, boundsEnd);
  const main = mainOffset(side, anchor, popover);
  const tail = clamp(anchorStart + anchorSize / 2 - cross, TAIL_INSET, size - TAIL_INSET);
  return along ? { left: cross, top: main, side, tail } : { left: main, top: cross, side, tail };
}

export function placePopover(request: PlacementRequest): Placement {
  return placeOn(request, chooseSide(request), request.align);
}

/** How much of the page a popover would cover at `box`: lower is better, 0 covers nothing. */
export type Cover = (box: Box) => number;

const ALIGNS: readonly Align[] = ["center", "start", "end"];

/**
 * The places a tip may take, in the order that settles a tie: the side asked
 * for, its opposite, then the two across; on each side the alignment asked
 * for, then centre, start and end, so the tip slides along the edge and its
 * tail keeps pointing at the anchor. Only places where the tip fits are listed.
 */
export function tipCandidates(request: PlacementRequest): readonly Placement[] {
  const preferred = request.side;
  const across: readonly Side[] = vertical(preferred) ? ["right", "left"] : ["bottom", "top"];
  const sides = [preferred, OPPOSITE[preferred], ...across].filter((side) => fits(request, side));
  const aligns = [request.align, ...ALIGNS.filter((align) => align !== request.align)];
  const seen = new Set<string>();
  const out: Placement[] = [];
  for (const side of sides) {
    for (const align of aligns) {
      const placement = placeOn(request, side, align);
      const key = `${side}:${Math.round(placement.left)}:${Math.round(placement.top)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(placement);
    }
  }
  return out;
}

/**
 * What a place across from the side asked for costs before it covers anything:
 * beside its anchor a tip lies on the line it explains, so it goes there only
 * when every place on the asked axis covers clearly more.
 */
export const ACROSS_COST = 4;

/**
 * The place that costs least among the places where the tip fits: what it
 * covers (`cover`), plus ACROSS_COST beside the anchor. Deterministic: the same
 * layout gives the same place, and a tie goes to the earlier candidate
 * (tipCandidates). With no place that fits, the ordinary flip decides.
 */
export function placeTip(request: PlacementRequest, cover: Cover): Placement {
  let best: Placement | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const placement of tipCandidates(request)) {
    const across = vertical(placement.side) !== vertical(request.side) ? ACROSS_COST : 0;
    const cost = across + cover({ left: placement.left, top: placement.top, width: request.popover.width, height: request.popover.height });
    if (cost < bestCost) {
      best = placement;
      bestCost = cost;
      if (cost === 0) break;
    }
  }
  return best ?? placePopover(request);
}

/** The viewport less the bars marked as covering the top of the screen (`data-covers-top`). */
export function screenBounds(): Box {
  const covers = [...document.querySelectorAll<HTMLElement>("[data-covers-top]")];
  const top = Math.max(0, ...covers.map((cover) => cover.getBoundingClientRect().bottom));
  return { left: 0, top, width: window.innerWidth, height: window.innerHeight - top };
}

/** Puts a popover element in place and tells its stylesheet the side and the tail. */
export function applyPlacement(element: HTMLElement, placement: Placement): void {
  element.style.left = `${Math.round(placement.left)}px`;
  element.style.top = `${Math.round(placement.top)}px`;
  element.dataset.side = placement.side;
  element.style.setProperty("--tail", `${Math.round(placement.tail)}px`);
}

type Measured = { style: { left: string; top: string }; offsetWidth: number; offsetHeight: number };

/**
 * The popover's own size, measured from the screen's top left corner. A fixed
 * popover shrinks to the room left of where it last stood, so a measure taken
 * there would wrap its words near an edge and place the same anchor's popover
 * somewhere else on the next show.
 */
export function naturalSize(element: Measured): Readonly<{ width: number; height: number }> {
  element.style.left = "0px";
  element.style.top = "0px";
  return { width: element.offsetWidth, height: element.offsetHeight };
}

/** Measures the popover and the anchor, places it, and returns where it went. With `cover`, it takes the place that covers least (placeTip). */
export function positionPopover(element: HTMLElement, anchor: Element, side: Side, align: Align, cover?: Cover): Placement {
  const rect = anchor.getBoundingClientRect();
  const request: PlacementRequest = {
    anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    popover: naturalSize(element),
    side,
    align,
    bounds: screenBounds(),
  };
  const placement = cover ? placeTip(request, cover) : placePopover(request);
  applyPlacement(element, placement);
  return placement;
}
