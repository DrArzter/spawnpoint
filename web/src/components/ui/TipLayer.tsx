import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { type Align, type Box, type Cover, type Side, positionPopover } from "../../lib/placement";
import { useLayer } from "./layer";

/*
 * The one tooltip for every surface: the front door, the shell and each skin.
 * A control names its tip with `data-tip`; the layer shows it on hover and on
 * keyboard focus (never on the focus a dialog moves after a click), hides it on
 * a press, on scroll and on resize, and places it on the side the nearest
 * `data-tip-side` asks for (above by default), aligned by `data-tip-align`.
 * On a touch screen only an anchor marked `data-tip-tap` (a tip with no action
 * of its own) shows its tip, and a tap toggles it. Among the places where it
 * fits, the tip takes the one that covers least of the page (placeTip), so it
 * does not sit over the words or controls around its anchor. A skin gives
 * only its look.
 */

const TIP_ID = "tip";

export type TipLook = Readonly<{
  /** The classes the tip is drawn with. */
  className: string;
  /** A worded button's label, as a selector of the button's direct child: a cut label shows whole in the tip. */
  labelSelector?: string;
}>;

export const DEFAULT_TIP_LOOK: TipLook = { className: "tip popover" };

type Found = Readonly<{ element: HTMLElement; text: string }>;

/** What a pointer or focus on `target` shows: its own `data-tip`, or the whole label of a worded button a narrow row has cut. */
export function tipOf(target: Element, labelSelector?: string): Found | null {
  const tipped = target.closest<HTMLElement>("[data-tip]");
  if (tipped) return { element: tipped, text: tipped.dataset.tip ?? "" };
  const button = labelSelector ? target.closest<HTMLElement>("button") : null;
  const label = button ? [...button.querySelectorAll<HTMLElement>(labelSelector!)].find((element) => element.parentElement === button) : undefined;
  if (!button || !label || label.scrollWidth <= label.clientWidth) return null;
  return { element: button, text: label.textContent ?? "" };
}

/** A row link's hit area covers its row; a mark that lets a press through to it (`data-through`) still shows its tip under a pointer. */
export function throughTipAt(target: Element, x: number, y: number): HTMLElement | null {
  const link = target.closest("a, button");
  if (!link) return null;
  return document.elementsFromPoint(x, y).find((element): element is HTMLElement => element instanceof HTMLElement && element.matches("[data-through][data-tip]") && !link.contains(element)) ?? null;
}

/** Whether a focus shows a tip: only a keyboard focus. A drawer that opens on a click moves focus to its close button, and that focus is not visible. */
export function focusShowsTip(focusVisible: boolean): boolean {
  return focusVisible;
}

/** What a touch press does: a tap on a tip-only anchor toggles its tip; any other touch hides it. */
export function touchOutcome(tapAnchor: boolean, shownHere: boolean): "show" | "hide" {
  return tapAnchor && !shownHere ? "show" : "hide";
}

const CONTENT = "button, a, input, select, textarea, label, [role=button], [role=img], svg, img, [data-tip]";

/** Whether an element is something a person reads or uses: a control, a mark, or words of its own. */
export function holdsContent(element: Element): boolean {
  if (element.closest("[data-layer]")) return false;
  if (element.matches(CONTENT)) return true;
  return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
}

const inside = (rect: DOMRect, x: number, y: number) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/**
 * Whether a point falls on content. Every element under the point counts,
 * but only where its own box holds the point: a row link's overlay spans its
 * whole row from a pseudo-element, and the words under it are what a tip covers.
 */
function contentAtPoint(x: number, y: number): boolean {
  return document.elementsFromPoint(x, y).some((element) => inside(element.getBoundingClientRect(), x, y) && holdsContent(element));
}

const COLUMNS = 5;
const ROWS = 3;

/** The points a place is read at: a fixed grid inside it, so one layout always gives one answer. */
export function samplePoints(box: Box): readonly Readonly<{ x: number; y: number }>[] {
  const points: { x: number; y: number }[] = [];
  for (let row = 1; row <= ROWS; row++) {
    for (let column = 1; column <= COLUMNS; column++) points.push({ x: box.left + (box.width * column) / (COLUMNS + 1), y: box.top + (box.height * row) / (ROWS + 1) });
  }
  return points;
}

/** What covering the anchor's own line costs against any other content: the line is what the tip explains. */
export const OWN_LINE_WEIGHT = 10;

/**
 * The cost of one point: content costs 1, content on the anchor's own line
 * costs OWN_LINE_WEIGHT, and a point outside the anchor's card costs 1 more,
 * even on empty page, so a tip stays inside the card when it can.
 */
export function pointCost(onContent: boolean, onOwnLine: boolean, outsideCard: boolean): number {
  const content = onContent ? (onOwnLine ? OWN_LINE_WEIGHT : 1) : 0;
  return content + (outsideCard ? 1 : 0);
}

/** How much of the page a tip for `anchor` would cover at a place: its grid points, weighted (pointCost). */
function coverFor(anchor: Element): Cover {
  const line = (anchor.closest("[role=row], tr, li") ?? anchor).getBoundingClientRect();
  // A card on the page or a dialog; a bar has none, and a tip leaves a bar by design.
  const card = anchor.closest("dialog, main section")?.getBoundingClientRect();
  return (box) => samplePoints(box).reduce((sum, { x, y }) => sum + pointCost(contentAtPoint(x, y), inside(line, x, y), card !== undefined && !inside(card, x, y)), 0);
}

type Running = Readonly<{ playState: string; finished: Promise<unknown> }>;

/** Resolves once the surface that holds an anchor stops moving: a drawer slides in, and a tip placed during the slide would stay where the anchor was. */
export async function whenStill(animations: readonly Running[]): Promise<void> {
  await Promise.allSettled(animations.filter((animation) => animation.playState === "running").map((animation) => animation.finished));
}

export function TipLayer({ look = DEFAULT_TIP_LOOK }: Readonly<{ look?: TipLook }>) {
  const [text, setText] = useState<string | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const labelSelector = look.labelSelector;

  useEffect(() => {
    const hide = () => {
      anchor.current?.removeAttribute("aria-describedby");
      anchor.current = null;
      setText(null);
    };
    const show = (found: Found | null) => {
      if (!found || found.element === anchor.current) return;
      hide();
      if (!found.text) return;
      anchor.current = found.element;
      found.element.setAttribute("aria-describedby", TIP_ID);
      setText(found.text);
    };
    const at = (target: EventTarget | null) => (target instanceof Element ? tipOf(target, labelSelector) : null);
    const over = (event: PointerEvent) => { if (event.pointerType !== "touch") show(at(event.target)); };
    // Under a row link's overlay the pointer never enters a pass-through mark, so the move is read against the point.
    const move = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.pointerType !== "mouse") return;
      const through = throughTipAt(event.target, event.clientX, event.clientY);
      if (through) show({ element: through, text: through.dataset.tip ?? "" });
      else if (anchor.current?.hasAttribute("data-through") && !anchor.current.contains(event.target)) hide();
    };
    const out = (event: PointerEvent | FocusEvent) => {
      if (event instanceof PointerEvent && event.pointerType === "touch") return;
      const next = event.relatedTarget;
      if (anchor.current && next instanceof Node && anchor.current.contains(next)) return;
      if (anchor.current && event.target instanceof Node && anchor.current.contains(event.target)) hide();
    };
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && focusShowsTip(event.target.matches(":focus-visible"))) show(at(event.target));
    };
    // A press acts on the control: the tip under it, or under a drawer it opens, would only cover the result.
    const press = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return hide();
      const found = at(event.target);
      const tapAnchor = Boolean(found?.element.hasAttribute("data-tip-tap"));
      if (touchOutcome(tapAnchor, found?.element === anchor.current) === "show") show(found);
      else hide();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", out);
    document.addEventListener("keydown", key);
    // A tip is placed against the viewport, so anything that moves the page leaves it behind.
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", out);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [labelSelector]);

  useLayer(tip, text !== null);

  // The shared placement: a gap, a tail at the anchor's middle, flipped when its side does not fit.
  useLayoutEffect(() => {
    const element = tip.current;
    const target = anchor.current;
    if (!element || !target || text === null) return;
    const side = (target.closest<HTMLElement>("[data-tip-side]")?.dataset.tipSide ?? "top") as Side;
    const align = (target.closest<HTMLElement>("[data-tip-align]")?.dataset.tipAlign ?? "center") as Align;
    const moving = target.closest("dialog")?.getAnimations?.().filter((animation) => animation.playState === "running") ?? [];
    element.style.visibility = "";
    if (moving.length === 0) {
      positionPopover(element, target, side, align, coverFor(target));
      return;
    }
    // Hidden until the anchor comes to rest, then placed there if this tip still belongs to it.
    element.style.visibility = "hidden";
    void whenStill(moving).then(() => {
      if (anchor.current !== target || !target.isConnected) return;
      positionPopover(element, target, side, align, coverFor(target));
      element.style.visibility = "";
    });
  }, [text]);

  return <div className={look.className} data-layer="tip" id={TIP_ID} popover="manual" ref={tip} role="tooltip">{text}</div>;
}
