import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useLayer } from "../../../components/ui/layer";
import { type Align, type Side, positionPopover } from "../../../lib/placement";

/*
 * One tooltip for the whole skin. A control names its tip with `data-tip`;
 * this layer shows it on hover and keyboard focus, on the side the nearest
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
    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move);
    document.addEventListener("focusin", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("focusout", out);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("focusin", over);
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
    positionPopover(element, target, side, align);
  }, [placed]);

  return <div className="c-tip c-popover" data-layer="tip" id={TIP_ID} popover="manual" ref={tip} role="tooltip">{placed?.text}</div>;
}
