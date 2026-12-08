import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useLayer } from "../../../components/ui/layer";
import { type Align, type Side, positionPopover } from "../../../lib/placement";

/*
 * One tooltip for the whole skin. A control names its tip with `data-tip`;
 * this layer shows it on hover and keyboard focus (never on the focus a dialog
 * moves after a click), hides it on any press, on the side the nearest
 * `data-tip-side` asks for (above by default; the page header asks for below),
 * aligned by `data-tip-align`, and ties it to the anchor with aria-describedby
 * while it shows. It is a popover, so a dialog cannot cover it.
 */

const TIP_ID = "c-tip";

type Placed = Readonly<{ text: string }>;

/**
 * What a pointer or focus on `target` shows: its own `data-tip`, or the whole
 * label of a worded button whose label a narrow row has cut.
 */
export function tipOf(target: Element): Readonly<{ element: HTMLElement; text: string }> | null {
  const tipped = target.closest<HTMLElement>("[data-tip]");
  if (tipped) return { element: tipped, text: tipped.dataset.tip ?? "" };
  const button = target.closest<HTMLElement>(".c-btn");
  const label = button?.querySelector<HTMLElement>(":scope > span:not(.c-sr)");
  if (!button || !label || label.scrollWidth <= label.clientWidth) return null;
  return { element: button, text: label.textContent ?? "" };
}

/** A row link's hit area covers its row; a mark that lets a press through to it (`data-through`) still shows its tip under a pointer. */
export function throughTipAt(target: Element, x: number, y: number): HTMLElement | null {
  if (!target.closest(".c-track-title, .c-col-lead a")) return null;
  return document.elementsFromPoint(x, y).find((element): element is HTMLElement => element instanceof HTMLElement && element.matches("[data-through][data-tip]")) ?? null;
}

/**
 * Whether a focus shows a tip: only a keyboard focus. A drawer that opens on
 * a click moves focus to its close button, and that focus is not visible.
 */
export function focusShowsTip(focusVisible: boolean): boolean {
  return focusVisible;
}

type Running = Readonly<{ playState: string; finished: Promise<unknown> }>;

/**
 * Resolves once the surface that holds an anchor stops moving: a drawer slides
 * in, and a tip placed during the slide would stay where the anchor was.
 */
export async function whenStill(animations: readonly Running[]): Promise<void> {
  await Promise.allSettled(animations.filter((animation) => animation.playState === "running").map((animation) => animation.finished));
}

export function TooltipLayer() {
  const [placed, setPlaced] = useState<Placed | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const show = (target: EventTarget | null) => {
      const found = target instanceof Element ? tipOf(target) : null;
      const element = found?.element ?? null;
      if (!element || element === anchor.current) return;
      hide();
      const text = found?.text;
      if (!text) return;
      anchor.current = element;
      element.setAttribute("aria-describedby", TIP_ID);
      setPlaced({ text });
    };
    const hide = () => {
      anchor.current?.removeAttribute("aria-describedby");
      anchor.current = null;
      setPlaced(null);
    };
    const over = (event: Event) => show(event.target);
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && focusShowsTip(event.target.matches(":focus-visible"))) show(event.target);
    };
    // Under a row link's overlay the pointer never enters a pass-through mark, so the move is read against the point.
    const move = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.pointerType !== "mouse") return;
      const through = throughTipAt(event.target, event.clientX, event.clientY);
      if (through) show(through);
      else if (anchor.current?.hasAttribute("data-through") && !anchor.current.contains(event.target)) hide();
    };
    const out = (event: Event) => {
      const next = (event as MouseEvent | FocusEvent).relatedTarget;
      if (anchor.current && next instanceof Node && anchor.current.contains(next)) return;
      if (anchor.current && event.target instanceof Node && anchor.current.contains(event.target)) hide();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    // A press acts on the control: the tip under it, or under a drawer it opens, would only cover the result.
    const press = () => hide();
    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerout", out);
    document.addEventListener("focusout", out);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("focusout", out);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);

  useLayer(tip, placed !== null);

  // The shared placement: a gap, a tail at the anchor's middle, flipped when its side does not fit.
  useLayoutEffect(() => {
    const element = tip.current;
    const target = anchor.current;
    if (!element || !target || !placed) return;
    const side = (target.closest<HTMLElement>("[data-tip-side]")?.dataset.tipSide ?? "top") as Side;
    const align = (target.closest<HTMLElement>("[data-tip-align]")?.dataset.tipAlign ?? "center") as Align;
    const moving = target.closest("dialog")?.getAnimations?.().filter((animation) => animation.playState === "running") ?? [];
    element.style.visibility = "";
    if (moving.length === 0) {
      positionPopover(element, target, side, align);
      return;
    }
    // Hidden until the anchor comes to rest, then placed there if this tip still belongs to it.
    element.style.visibility = "hidden";
    void whenStill(moving).then(() => {
      if (anchor.current !== target || !target.isConnected) return;
      positionPopover(element, target, side, align);
      element.style.visibility = "";
    });
  }, [placed]);

  return <div className="c-tip c-popover" data-layer="tip" id={TIP_ID} popover="manual" ref={tip} role="tooltip">{placed?.text}</div>;
}
