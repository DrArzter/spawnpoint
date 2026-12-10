import { useEffect, useRef, type ReactNode } from "react";

import { reducedMotion } from "./motion";

/**
 * Lets the height of what it holds glide instead of snap. A tab's content
 * grows or shrinks when its data arrives or another world's replaces it; the
 * box eases from the old height to the new one while the content is already at
 * its final size, so nothing below it jumps and nothing is shown twice. It
 * clips only while it moves. Under reduced motion the height just changes.
 */
export function Settle({ children }: Readonly<{ children: ReactNode }>) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outer = box.current;
    const inner = content.current;
    if (!outer || !inner || typeof ResizeObserver === "undefined") return;
    // The body fills the free height of its tab (the fill chain), so its box
    // follows the held height while the panel glides. Only the content's own
    // height starts a glide: measure it with the fill off for one layout, and
    // ignore any change the fill or the hold makes.
    const natural = () => {
      inner.style.flex = "none";
      const height = inner.getBoundingClientRect().height;
      inner.style.flex = "";
      return height;
    };
    let settled = natural();
    let shown = outer.getBoundingClientRect().height;
    // The glide in progress; a newer one replaces it, and only the current one ends the hold.
    let glide: Animation | null = null;
    const done = () => {
      glide = null;
      delete outer.dataset.settling;
      outer.style.height = "";
      shown = outer.getBoundingClientRect().height;
    };
    const observer = new ResizeObserver(() => {
      const next = natural();
      // Sub-pixel layout differences are not a change of content.
      if (Math.abs(next - settled) <= 1) {
        if (outer.dataset.settling === undefined) shown = outer.getBoundingClientRect().height;
        return;
      }
      const from = outer.dataset.settling === undefined ? shown : outer.getBoundingClientRect().height;
      settled = next;
      // During a view transition its group already eases the size; a second
      // height animation would finish after it and show as a jump.
      if (reducedMotion() || document.documentElement.dataset.transition !== undefined) {
        done();
        return;
      }
      // Start where the old content ended, commit that, then move to the new height.
      delete outer.dataset.settling;
      outer.style.height = `${from}px`;
      outer.getBoundingClientRect(); // forces layout, so the start height is committed
      outer.dataset.settling = "";
      outer.style.height = `${next}px`;
      // The hold ends when the height transition itself ends; with none to run, at once.
      const mine = outer.getAnimations().find((motion) => motion instanceof CSSTransition && motion.transitionProperty === "height") ?? null;
      glide = mine;
      if (mine === null) done();
      else mine.finished.then(() => { if (glide === mine) done(); }, () => undefined);
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
      done();
    };
  }, []);
  return (
    <div className="c-settle" ref={box}>
      <div className="c-settle-body" ref={content}>{children}</div>
    </div>
  );
}
