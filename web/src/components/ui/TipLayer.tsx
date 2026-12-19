import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { type Align, type Box, type Cover, type Side, positionPopover } from "../../lib/placement";
import { useLayer } from "./layer";

/*
 * The one tooltip for every surface: the front door, the shell and each skin.
 * A control names its tip with `data-tip`; the layer shows it on hover and on
 * keyboard focus (never on the focus a dialog moves after a click), hides it on
 * a press, on scroll and on resize, and places it on the side the nearest
 * `data-tip-side` asks for (above by default), aligned by `data-tip-align`.
 * A pointer that rests on an anchor waits TIP_REST_MS for the first tip; while
 * a tip shows, and for TIP_WARM_MS after, the next one opens at once, so a row
 * of controls reads in one pass. Focus and a tap never wait.
 * On a touch screen an anchor with no action of its own (isTipOnly) shows its
 * tip, and a tap toggles it; a control acts. Among the places where it
 * fits, the tip takes the one that covers least of the page (placeTip), so it
 * does not sit over the words or controls around its anchor. A skin gives
 * only its look.
 */

const TIP_ID = "tip";

export type TipLook = Readonly<{
  /** The classes the tip is drawn with. */
  className: string;
}>;

export const DEFAULT_TIP_LOOK: TipLook = { className: "tip popover" };

type Found = Readonly<{ element: HTMLElement; text: string }>;

/** Whether an element, or anything in it, is cut short by its box: an ellipsis or a clipped line. */
export function isCut(element: Element): boolean {
  return [element, ...element.querySelectorAll("*")].some((part) => part.scrollWidth > part.clientWidth + 1);
}

/**
 * What a pointer or focus on `target` shows: the nearest `data-tip`, always;
 * or the whole value of a `data-cut` element, only while its box cuts it. The
 * browser's own `title` is never used: it would draw a second tip beside this one.
 */
export function tipOf(target: Element): Found | null {
  const tipped = target.closest<HTMLElement>("[data-tip]");
  const cut = target.closest<HTMLElement>("[data-cut]");
  if (cut && (!tipped || tipped.contains(cut)) && isCut(cut)) return { element: cut, text: cut.dataset.cut || (cut.textContent ?? "") };
  return tipped ? { element: tipped, text: tipped.dataset.tip ?? "" } : null;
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

/** What a tip waits for under a pointer that came to rest on its anchor. */
export const TIP_REST_MS = 350;
/** How long after a tip hides the next one still opens at once. */
export const TIP_WARM_MS = 400;

export type TipCause = "pointer" | "focus" | "touch" | "change";

/**
 * How long a tip waits before it shows. Only a pointer waits, and only for
 * the first tip: a pointer that crosses the page opens nothing, and one that
 * walks a row of controls reads each at once.
 */
export function tipDelay(cause: TipCause, warm: boolean): number {
  return cause === "pointer" && !warm ? TIP_REST_MS : 0;
}

const CONTROL = "a[href], button, input, select, textarea, label, summary, [role=button], [role=radio], [role=option], [role=menuitem], [role=menuitemradio], [role=switch], [role=tab]";

/**
 * Whether an anchor has no action of its own: it is no control and stands in
 * none. A tap toggles such an anchor's tip; a tap on a control does what the
 * control does.
 */
export function isTipOnly(anchor: Pick<Element, "closest">): boolean {
  return anchor.closest(CONTROL) === null;
}

/**
 * Whether a tip adds to what its anchor is already called. A tip that only
 * shows a hidden label (an icon button, an indicator) is the name itself, and
 * describing the anchor with it would say the name twice.
 */
export function tipDescribes(text: string, name: string | null): boolean {
  return text.trim() !== (name ?? "").trim();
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
  let content = 0;
  if (onContent) content = onOwnLine ? OWN_LINE_WEIGHT : 1;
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

/**
 * The width a tip keeps once it hugs its widest line. A box whose words wrap
 * keeps its full max-width, so a long link broken at its slashes leaves a
 * blank band on the right; the slack between that line and the content edge goes.
 */
export function fittedWidth(width: number, contentRight: number, lineRights: readonly number[]): number {
  if (lineRights.length === 0) return width;
  const slack = Math.floor(contentRight - Math.max(...lineRights));
  return slack > 0 ? width - slack : width;
}

/** Sizes the tip to its words, measured from the screen's corner so where it last stood does not count. */
function fitToLines(element: HTMLElement): void {
  element.style.width = "";
  element.style.left = "0px";
  element.style.top = "0px";
  const range = document.createRange();
  range.selectNodeContents(element);
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const contentRight = box.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
  const width = fittedWidth(box.width, contentRight, [...range.getClientRects()].map((line) => line.right));
  if (width < box.width) element.style.width = `${width}px`;
}

/** Resolves once the surface that holds an anchor stops moving: a drawer slides in, and a tip placed during the slide would stay where the anchor was. */
export async function whenStill(animations: readonly Running[]): Promise<void> {
  await Promise.allSettled(animations.filter((animation) => animation.playState === "running").map((animation) => animation.finished));
}

export function TipLayer({ look = DEFAULT_TIP_LOOK }: Readonly<{ look?: TipLook }>) {
  const [text, setText] = useState<string | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // The tip that waits for its pointer to rest, and when the last one hid.
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let hidAt = Number.NEGATIVE_INFINITY;
    let waitingFor: HTMLElement | null = null;
    let pressed: HTMLElement | null = null;
    // The anchor this layer described; one that names its own description keeps it.
    let described: HTMLElement | null = null;
    const hide = () => {
      clearTimeout(waiting);
      waiting = undefined;
      waitingFor = null;
      if (anchor.current) hidAt = performance.now();
      described?.removeAttribute("aria-describedby");
      described = null;
      anchor.current = null;
      setText(null);
    };
    const open = (found: Found) => {
      hide();
      anchor.current = found.element;
      const name = found.element.getAttribute("aria-label") ?? found.element.textContent;
      if (tipDescribes(found.text, name) && !found.element.hasAttribute("aria-describedby")) {
        found.element.setAttribute("aria-describedby", TIP_ID);
        described = found.element;
      }
      setText(found.text);
    };
    const show = (found: Found | null, cause: TipCause) => {
      if (!found || found.element === anchor.current || found.element === waitingFor) return;
      if (!found.text) return hide();
      const warm = anchor.current !== null || performance.now() - hidAt < TIP_WARM_MS;
      const wait = tipDelay(cause, warm);
      if (wait === 0) return open(found);
      hide();
      waitingFor = found.element;
      waiting = setTimeout(() => { if (found.element.isConnected) open(found); }, wait);
    };
    const at = (target: EventTarget | null) => (target instanceof Element ? tipOf(target) : null);
    // A pointer that holds a button is dragging something: no tip opens until it is let go.
    const over = (event: PointerEvent) => { if (event.pointerType !== "touch" && event.buttons === 0) show(at(event.target), "pointer"); };
    // Under a row link's overlay the pointer never enters a pass-through mark, so the move is read against the point.
    const move = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.pointerType !== "mouse" || event.buttons !== 0) return;
      const through = throughTipAt(event.target, event.clientX, event.clientY);
      if (through) show({ element: through, text: through.dataset.tip ?? "" }, "pointer");
      else if (anchor.current?.hasAttribute("data-through") && !anchor.current.contains(event.target)) hide();
    };
    const out = (event: PointerEvent | FocusEvent) => {
      if (event instanceof PointerEvent && event.pointerType === "touch") return;
      const next = event.relatedTarget;
      if (anchor.current && next instanceof Node && anchor.current.contains(next)) return;
      if (anchor.current && event.target instanceof Node && anchor.current.contains(event.target)) return hide();
      // The pointer left before its tip came.
      if (waitingFor && event.target instanceof Node && waitingFor.contains(event.target)) hide();
    };
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && focusShowsTip(event.target.matches(":focus-visible"))) show(at(event.target), "focus");
    };
    // A press acts on the control: the tip under it, or under a drawer it opens, would only cover the result.
    const press = (event: PointerEvent) => {
      const found = at(event.target);
      pressed = found?.element ?? null;
      if (event.pointerType !== "touch") return hide();
      const tapAnchor = found !== null && isTipOnly(found.element);
      if (touchOutcome(tapAnchor, found?.element === anchor.current) === "show") show(found, "touch");
      else hide();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    // A control whose press changes its own tip (Copy to Copied) says the new words at once, in place.
    const changed = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target;
        if (!(element instanceof HTMLElement) || (element !== pressed && element !== anchor.current)) continue;
        const next = element.dataset.tip ?? "";
        const here = element === anchor.current;
        if (here) hide();
        if (next && (here || element.matches(":hover, :focus-visible"))) show({ element, text: next }, "change");
      }
    });
    changed?.observe(document.body, { attributes: true, attributeFilter: ["data-tip"], subtree: true });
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
      clearTimeout(waiting);
      changed?.disconnect();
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
  }, []);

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
    fitToLines(element);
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
