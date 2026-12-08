import assert from "node:assert/strict";
import test from "node:test";

import { ACROSS_COST, POPOVER_GAP, POPOVER_MARGIN, type Box, naturalSize, placePopover, placeTip, tipCandidates } from "../src/lib/placement.ts";

const screen = { left: 0, top: 60, width: 1000, height: 700 };
const chip = { left: 300, top: 120, width: 80, height: 28 };
const tip = { width: 200, height: 32 };

test("a popover keeps a gap from its anchor on the side asked for", () => {
  const below = placePopover({ anchor: chip, popover: tip, side: "bottom", align: "center", bounds: screen });
  assert.equal(below.side, "bottom");
  assert.equal(below.top, chip.top + chip.height + POPOVER_GAP);
  const right = placePopover({ anchor: chip, popover: tip, side: "right", align: "center", bounds: screen });
  assert.equal(right.side, "right");
  assert.equal(right.left, chip.left + chip.width + POPOVER_GAP);
});

test("a popover flips when its side would cover the top bar or leave the screen", () => {
  // The bar covers the top 60 px; 40 px above the anchor is less than the tip and its gap.
  const flipped = placePopover({ anchor: { ...chip, top: 100 }, popover: tip, side: "top", align: "center", bounds: screen });
  assert.equal(flipped.side, "bottom");
  const roomy = placePopover({ anchor: { ...chip, top: 400 }, popover: tip, side: "top", align: "center", bounds: screen });
  assert.equal(roomy.side, "top");
  assert.equal(roomy.top, 400 - POPOVER_GAP - tip.height);
});

test("start, centre and end line the popover up with the anchor, and the tail always points at its middle", () => {
  const middle = chip.left + chip.width / 2;
  for (const align of ["start", "center", "end"] as const) {
    const placed = placePopover({ anchor: chip, popover: tip, side: "bottom", align, bounds: screen });
    assert.equal(placed.left + placed.tail, middle, `${align}: the tail points at the anchor's middle`);
  }
  assert.equal(placePopover({ anchor: chip, popover: tip, side: "bottom", align: "start", bounds: screen }).left, chip.left);
  assert.equal(placePopover({ anchor: chip, popover: tip, side: "bottom", align: "end", bounds: screen }).left, chip.left + chip.width - tip.width);
});

test("a popover stays on the screen, and its tail stays off its corners", () => {
  const edge = { left: 2, top: 300, width: 24, height: 24 };
  const placed = placePopover({ anchor: edge, popover: tip, side: "bottom", align: "center", bounds: screen });
  assert.equal(placed.left, POPOVER_MARGIN, "pushed back onto the screen");
  assert.ok(placed.tail >= 14, "the tail does not sit on the rounded corner");
  const far = placePopover({ anchor: { left: 990, top: 300, width: 10, height: 10 }, popover: tip, side: "bottom", align: "center", bounds: screen });
  assert.equal(far.left + tip.width, screen.width - POPOVER_MARGIN);
  assert.ok(far.tail <= tip.width - 14);
});

test("with no room on either side, the popover takes the roomier one", () => {
  const cramped = placePopover({ anchor: { left: 300, top: 90, width: 40, height: 600 }, popover: tip, side: "top", align: "center", bounds: screen });
  assert.equal(cramped.side, "bottom");
});

// Content as boxes: a place costs the area it shares with them.
function coverOf(content: readonly Box[]) {
  return (box: Box) => content.reduce((sum, item) => {
    const width = Math.min(box.left + box.width, item.left + item.width) - Math.max(box.left, item.left);
    const height = Math.min(box.top + box.height, item.top + item.height) - Math.max(box.top, item.top);
    return sum + Math.max(0, width) * Math.max(0, height);
  }, 0);
}

const middle = (placement: { left: number; tail: number }) => placement.left + placement.tail;

test("on an empty page a tip takes the side and alignment asked for", () => {
  const request = { anchor: chip, popover: tip, side: "top" as const, align: "center" as const, bounds: screen };
  assert.deepEqual(placeTip(request, coverOf([])), placePopover(request));
});

test("a tip leaves the side where it would cover words for one where it covers none", () => {
  const words = { left: 200, top: 70, width: 400, height: 40 };
  const placed = placeTip({ anchor: chip, popover: tip, side: "top", align: "center", bounds: screen }, coverOf([words]));
  assert.equal(placed.side, "bottom");
});

test("a tip slides along its side, and its tail still points at the anchor's middle", () => {
  // Words above-left of the anchor: the centred place covers them, the start-aligned place does not.
  const words = { left: 100, top: 70, width: 190, height: 40 };
  const placed = placeTip({ anchor: chip, popover: tip, side: "top", align: "center", bounds: screen }, coverOf([words]));
  assert.equal(placed.side, "top");
  assert.equal(placed.left, chip.left);
  assert.equal(middle(placed), chip.left + chip.width / 2);
});

test("a tie goes to the earlier place, so one layout always gives one answer", () => {
  const everywhere = () => 1;
  const request = { anchor: chip, popover: tip, side: "top" as const, align: "center" as const, bounds: screen };
  const first = placeTip(request, everywhere);
  assert.deepEqual(first, tipCandidates(request)[0]);
  assert.deepEqual(placeTip(request, everywhere), first);
});

test("the places are the side asked for, its opposite, then across; each with every alignment", () => {
  const sides = tipCandidates({ anchor: chip, popover: tip, side: "top", align: "center", bounds: screen }).map((placement) => placement.side);
  assert.deepEqual([...new Set(sides)], ["top", "bottom", "right", "left"]);
  assert.equal(sides.filter((side) => side === "top").length, 3);
});

test("with no place where it fits, a tip falls back to the ordinary flip", () => {
  const cramped = { left: 0, top: 0, width: 220, height: 60 };
  const anchor = { left: 90, top: 16, width: 40, height: 28 };
  const request = { anchor, popover: tip, side: "top" as const, align: "center" as const, bounds: cramped };
  assert.deepEqual(tipCandidates(request), []);
  assert.deepEqual(placeTip(request, () => 0), placePopover(request));
});

test("a tip goes beside its anchor only when above and below cost clearly more", () => {
  const request = { anchor: chip, popover: tip, side: "top" as const, align: "center" as const, bounds: screen };
  const vertical = (box: Box) => box.top + box.height <= chip.top || box.top >= chip.top + chip.height;
  // Above and below each cover a little: beside costs ACROSS_COST, so the tip stays above.
  assert.equal(placeTip(request, (box) => (vertical(box) ? ACROSS_COST : 0)).side, "top");
  // Above and below cover much more: the tip goes beside, right before left.
  assert.equal(placeTip(request, (box) => (vertical(box) ? ACROSS_COST + 1 : 0)).side, "right");
});

test("a popover is measured from the same corner every time, so where it last stood never changes its size", () => {
  // A fixed box shrinks to the room on its right, as the browser does.
  const element = { style: { left: "900px", top: "40px" }, get offsetWidth() { return Math.min(300, 1000 - Number.parseFloat(this.style.left)); }, offsetHeight: 30 };
  const first = naturalSize(element);
  element.style.left = "120px";
  assert.deepEqual(naturalSize(element), first);
  assert.equal(first.width, 300);
});
