import { reducedMotion } from "./motion";

export type TransitionKind = "page" | "pane" | "tab";
export type TransitionDirection = "forward" | "back" | "none";

type ViewTransitionDocument = Document & { startViewTransition?: (update: () => Promise<void>) => { finished?: Promise<void> } | undefined };

/**
 * Whether this browser runs the console's view transitions and the person did not ask for less motion. The
 * choreography names its groups by class (`view-transition-class`, Chromium 125+). A browser with view transitions
 * but no classes (Samsung Internet on an older Chromium) drops every rule that names a class, the root's stillness
 * with them, so the whole screen cross-fades and a scrolled tab bar shows twice: it switches without them.
 */
export function canTransition(): boolean {
  return typeof (document as ViewTransitionDocument).startViewTransition === "function"
    && typeof CSS !== "undefined" && CSS.supports("view-transition-class", "move")
    && !reducedMotion();
}

/**
 * The one way the console moves between views (A1–A3). `kind` names what
 * moves (the page area, a split page's pane, or a tab panel) and `direction`
 * which way. `update` makes the change and calls `arrived` once the new view
 * has rendered; the snapshot is held until then, so no blank frame shows.
 * Every caller calls it on the commit that changes the view, never later. The
 * choreography itself lives in base.css.
 */
export function runTransition(kind: TransitionKind, direction: TransitionDirection, update: (arrived: () => void) => void): void {
  const start = (document as ViewTransitionDocument).startViewTransition;
  if (!start || !canTransition()) {
    update(() => undefined);
    return;
  }
  const root = document.documentElement;
  root.dataset.transition = kind;
  root.dataset.direction = direction;
  const clear = () => { delete root.dataset.transition; delete root.dataset.direction; };
  const transition = start.call(document, () => new Promise<void>((resolve) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    update(done);
  }));
  if (transition?.finished) transition.finished.then(clear, clear);
  else clear();
}

/** The root attributes a repaint lands on: the theme and the palette (index.html stamps the same two). */
const PAINT_ATTRIBUTES = ["data-theme", "data-palette"];

/**
 * A27: a change of the whole paint (the theme, the palette) cross-fades the screen as one picture instead of
 * cutting. Nothing moves. The old picture is held until the root wears the new paint, so the caller runs it only
 * for a choice that changes the paint. Where view transitions are missing or less motion is asked for, it cuts.
 */
export function runRepaint(update: () => void): void {
  const start = (document as ViewTransitionDocument).startViewTransition;
  const root = document.documentElement;
  if (!start || !canTransition() || root.dataset.transition !== undefined || typeof MutationObserver === "undefined") {
    update();
    return;
  }
  root.dataset.transition = "paint";
  const clear = () => { if (root.dataset.transition === "paint") delete root.dataset.transition; };
  const transition = start.call(document, () => new Promise<void>((resolve) => {
    const painted = new MutationObserver(() => { painted.disconnect(); resolve(); });
    painted.observe(root, { attributes: true, attributeFilter: PAINT_ATTRIBUTES });
    update();
  }));
  if (transition?.finished) transition.finished.then(clear, clear);
  else clear();
}
