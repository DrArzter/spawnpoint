import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { action } from "../../../core/actions";
import { chooseFile } from "../../../core/choose-file";
import { saveTextFile } from "../../../core/download";
import { arrange, defaultLayout, loadLayout, merge, readLayoutText, saveLayout, serialiseLayout, setHidden, step, withTiling, type Direction, type HomeLayout } from "../../../core/home-layout";
import { boxes, COLUMNS, linesOf, place, size, type CardRule, type TileBox } from "../../../core/home-tiles";
import { Icon } from "../../../icons";
import { t } from "../../../i18n";
import { Card } from "./Card";
import { Empty } from "./Empty";
import { Grid, InGrid } from "./Grid";
import { Overflow } from "./Overflow";
import { Grow } from "./Page";
import { useToast } from "./Toast";
import { PreviewFit } from "./TrackList";

/** From this width the cards stand on the grid and may be arranged; under it they stack (ADR-0128). */
const GRID_FROM = "(min-width: 1200px)";
/** The most an imported file may weigh; a layout is a few hundred bytes. */
const IMPORT_LIMIT = 64_000;

export type DashboardCard = Readonly<{
  id: string;
  /** The card's name in the layout menu and in what a screen reader hears. */
  title: string;
  /** The card. Null while this person may not see it or it has nothing to show; its place is kept. */
  node: ReactNode | null;
  /** Its place in the default layout, in columns and rows. */
  place: Readonly<{ x: number; y: number; w: number; h: number }>;
  /** The least size its content needs, where that is more than any card's (3 columns, 2 rows). */
  minW?: number;
  minH?: number;
  /** Stacked, the one card that takes the page's free height. */
  grows?: boolean;
  /** The node is a block of its own (a `Grid` of cells), not one `Card`. */
  block?: boolean;
}>;

function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(GRID_FROM);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(GRID_FROM).matches,
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(GRID_FROM).matches,
  );
}

function browserStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The width of the element the callback ref is given, kept as it changes. A callback ref, not a ref object, so the
 * grid is measured whenever it appears: the page draws its empty state first, while the cards still load.
 */
function useMeasuredWidth(fallback: number): Readonly<{ width: number; measure: (element: HTMLElement | null) => void; element: () => HTMLElement | null }> {
  const [width, setWidth] = useState(fallback);
  const observer = useRef<ResizeObserver | null>(null);
  const current = useRef<HTMLElement | null>(null);
  const measure = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    current.current = element;
    if (!element || typeof ResizeObserver === "undefined") return;
    setWidth(element.clientWidth);
    observer.current = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.current.observe(element);
  }, []);
  return { width, measure, element: () => current.current };
}

/** The grid's measures, from the tokens: a row of two line steps, one line step between cards, and a foot line. */
function gridMeasures(): Readonly<{ row: number; gap: number; edge: number }> {
  if (typeof getComputedStyle !== "function") return { row: 80, gap: 40, edge: 8 };
  const style = getComputedStyle(document.documentElement);
  return {
    row: Number.parseFloat(style.getPropertyValue("--c-dash-row")) || 80,
    gap: Number.parseFloat(style.getPropertyValue("--c-dash-line")) || 40,
    edge: Number.parseFloat(style.getPropertyValue("--c-dash-edge")) || 8,
  };
}

/** A gesture in progress: the card, what the pointer moves, and the layout a drop now would keep. */
type Hand = Readonly<{
  id: string;
  kind: "move" | "across" | "down";
  preview: HomeLayout;
  /** A card being moved: where it floats on the grid and its own size, in pixels, drawn smaller by `scale` around the
   * point the pointer holds (`ox`, `oy`), so a large card does not hide the page it is moved over. */
  float?: Readonly<{ x: number; y: number; w: number; h: number; scale: number; ox: number; oy: number }>;
  /** The grid's height when the gesture began: it is no shorter until the gesture ends, so the page under the
   * pointer does not scroll by itself when the preview is shorter. */
  floor: number;
}>;

/** What a gesture holds from its first event to its last; not drawn. */
type Grip = {
  id: string;
  kind: Hand["kind"];
  base: HomeLayout;
  /** The pointer on the grid when it went down, and now on the screen. */
  from: Readonly<{ x: number; y: number }>;
  now: { x: number; y: number };
  /** The pointer inside its card, and the card's size, in pixels. */
  held: Readonly<{ x: number; y: number; w: number; h: number }>;
  /** The card's size in the kept tiling, which a wanted size is counted from. */
  own: Readonly<{ w: number; h: number }>;
  floor: number;
  /** The grid's top on the screen at the last reading: a scroll moves it under a still pointer. */
  top: number;
  started: boolean;
  frame: number;
  end: () => void;
};

/** The pointer must travel this far before a press on the handle is a move. */
const THRESHOLD = 3;
/** Within this distance of the scroller's top or bottom a drag scrolls the page, at most this far each frame. */
const SCROLL_ZONE = 56;
const SCROLL_STEP = 18;
/** A card in the hand is drawn no wider than this share of the grid (and not under the least width), and no taller
 * than this share of the window: what it is moved over stays in sight. */
const LIFT_WIDTH = 0.3;
const LIFT_LEAST = 280;
const LIFT_HEIGHT = 0.3;
/** A line moved down at the foot of the page has this many rows of room under it, so the page can scroll to them. */
const FOOT_ROOM = 2;

function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
    const flow = getComputedStyle(node).overflowY;
    if ((flow === "auto" || flow === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

/**
 * A page of cards a person arranges (ADR-0128): from 1200px a 12-column grid of 80px rows, one line step apart. The
 * cards are a tiling (`home-tiles.ts`): bands, columns and stacks with no hole and no overlap, and what is kept is
 * what is drawn. A card moves by a drag from its handle; while it is in the hand every other card stands where the
 * drop would put it and a marker shows its own place, both from the one `place()` the drop keeps. A card resizes by
 * the line it shares with its neighbour: the line after its column, the line under it, or its band's foot. The handle
 * and the lines show while the pointer is over them or focus is in the card, so a click or a scroll never moves a card.
 * With the keyboard the focused handle moves its card with the arrow keys and resizes it with Shift and the arrow
 * keys; Escape puts a card in the hand back. The layout is kept in the browser for each identity. Reset, the hidden
 * cards, Export and Import are one menu in the page header. Under 1200px the cards stack in the layout's order and
 * nothing moves. It gives a page its header actions and its body: the body holds the page's one `Grow`.
 */
export function useDashboard({ cards, identityId, label }: Readonly<{ cards: readonly DashboardCard[]; identityId: string; /** Names the grid of cards. */ label: string }>): Readonly<{ actions: ReactNode; body: ReactNode }> {
  const wide = useWide();
  const toast = useToast();
  const hintId = useId();
  const rulesKey = JSON.stringify(cards.map((card) => [card.id, card.place, card.minW, card.minH]));
  // The rules change only when a card's place or least size does; the cards array is new on every render.
  const rules = useMemo<readonly CardRule[]>(() => cards.map((card) => ({ id: card.id, ...card.place, minW: card.minW, minH: card.minH })), [rulesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownKey = cards.filter((card) => card.node !== null).map((card) => card.id).join("\n");
  const shown = useMemo<ReadonlySet<string>>(() => new Set(shownKey === "" ? [] : shownKey.split("\n")), [shownKey]);

  const [kept, setKept] = useState(() => ({ identityId, layout: loadLayout(browserStore(), identityId, rules) }));
  // Another identity in the same tab reads its own layout.
  const layout = kept.identityId === identityId ? kept.layout : loadLayout(browserStore(), identityId, rules);
  const [hand, setHand] = useState<Hand | null>(null);
  const [said, setSaid] = useState("");
  // A card just let go grows back around the point it was held by, so its scale comes back without a jump.
  const [landing, setLanding] = useState<Readonly<{ id: string; ox: number; oy: number }> | null>(null);
  const { width, measure, element } = useMeasuredWidth(1200);
  const measures = useMemo(gridMeasures, [wide]);
  const column = (width - (COLUMNS - 1) * measures.gap) / COLUMNS;
  const stepX = column + measures.gap;
  const stepY = measures.row + measures.gap;
  const refocus = useRef<string | null>(null);
  const grip = useRef<Grip | null>(null);
  const titleOf = (id: string) => cards.find((card) => card.id === id)?.title ?? id;

  const keep = useCallback((next: HomeLayout) => {
    setKept({ identityId, layout: next });
    saveLayout(browserStore(), identityId, next, rules);
  }, [identityId, rules]);

  // A card moved by the keyboard keeps focus on its handle and is brought into view.
  useLayoutEffect(() => {
    if (refocus.current === null) return;
    const handle = element()?.querySelector<HTMLElement>(`[data-card="${refocus.current}"] .c-dash-grip`);
    handle?.scrollIntoView({ block: "nearest" });
    if (handle && document.activeElement !== handle) handle.focus({ preventScroll: true });
    refocus.current = null;
  });

  // A gesture that outlives the grid (the page left, the window narrowed) ends with it.
  useEffect(() => () => grip.current?.end(), []);

  const say = (id: string, next: HomeLayout, what: "at" | "sized") => {
    const box = arrange(next, shown).find((item) => item.id === id);
    if (!box) return;
    setSaid(what === "at"
      ? t("dashboard.at", { title: titleOf(id), column: box.x + 1, row: box.y + 1 })
      : t("dashboard.sized", { title: titleOf(id), columns: box.w, rows: box.h }));
  };

  // The one reading of a gesture, for every pointer event, every scrolled frame and the drop: the pointer on the grid
  // gives the layout a drop now would keep. The preview draws it and the drop keeps the same value.
  const read = (now: Grip): Hand | null => {
    const grid = element()?.querySelector(".c-dash")?.getBoundingClientRect();
    if (!grid) return null;
    now.top = grid.top;
    const at = { x: now.now.x - grid.left, y: now.now.y - grid.top };
    if (now.kind === "move") {
      const next = place(now.base, rules, shown, now.id, { col: at.x / stepX, row: at.y / stepY });
      const scale = Math.min(1, Math.max(LIFT_LEAST, grid.width * LIFT_WIDTH) / now.held.w, (window.innerHeight * LIFT_HEIGHT) / now.held.h);
      return { id: now.id, kind: "move", floor: now.floor, preview: withTiling(now.base, next), float: { x: at.x - now.held.x, y: at.y - now.held.y, w: now.held.w, h: now.held.h, scale, ox: now.held.x, oy: now.held.y } };
    }
    const wanted = now.kind === "across" ? { w: now.own.w + Math.round((at.x - now.from.x) / stepX) } : { h: now.own.h + Math.round((at.y - now.from.y) / stepY) };
    return { id: now.id, kind: now.kind, floor: now.floor, preview: withTiling(now.base, size(now.base, rules, now.id, wanted, shown)) };
  };

  const begin = (kind: Hand["kind"], id: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || grip.current) return;
    const grid = element()?.querySelector(".c-dash")?.getBoundingClientRect();
    const card = element()?.querySelector(`[data-card="${id}"]`)?.getBoundingClientRect();
    const own = boxes(layout).find((box) => box.id === id);
    if (!grid || !card || !own) return;
    // No focus change and no selected text: a pointer drag leaves focus where it was.
    event.preventDefault();
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    target.setPointerCapture?.(pointerId);
    const scroller = scrollerOf(element());
    const now: Grip = {
      id, kind, base: layout, own, started: kind !== "move", frame: 0, floor: grid.height, top: grid.top,
      from: { x: event.clientX - grid.left, y: event.clientY - grid.top },
      now: { x: event.clientX, y: event.clientY },
      held: { x: event.clientX - card.left, y: event.clientY - card.top, w: card.width, h: card.height },
      end: () => undefined,
    };
    let last: Hand | null = null;
    const draw = () => {
      const next = read(now);
      if (!next) return;
      // One value for one picture, so React and the marker keep still while the answer is the same.
      const preview = last && serialiseLayout(last.preview) === serialiseLayout(next.preview) ? last.preview : next.preview;
      last = { ...next, preview };
      setHand(last);
    };
    // A drag near the scroller's top or bottom scrolls the page. A frame in which the grid moved under the pointer,
    // by this scroll or by the wheel, reads the gesture again.
    const scroll = () => {
      now.frame = requestAnimationFrame(scroll);
      if (!now.started) return;
      const top = element()?.querySelector(".c-dash")?.getBoundingClientRect().top;
      if (top !== undefined && top !== now.top) draw();
      if (!scroller || now.kind === "across") return;
      const box = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      const high = Math.max(0, box.top);
      const bottom = Math.min(window.innerHeight, box.bottom);
      const by = now.now.y < high + SCROLL_ZONE ? -SCROLL_STEP : now.now.y > bottom - SCROLL_ZONE ? SCROLL_STEP : 0;
      if (by === 0) return;
      scroller.scrollTop += by;
    };
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return;
      now.now = { x: moved.clientX, y: moved.clientY };
      if (!now.started && Math.hypot(moved.clientX - grid.left - now.from.x, moved.clientY - grid.top - now.from.y) < THRESHOLD) return;
      now.started = true;
      draw();
    };
    const finish = (dropped: boolean) => {
      // The drop reads the gesture once more, as every step did, and keeps that value.
      if (dropped && now.started) draw();
      if (kind === "move" && now.started) setLanding({ id, ox: now.held.x, oy: now.held.y });
      const next = dropped ? last?.preview : undefined;
      now.end();
      if (!now.started) return;
      if (next && next !== now.base) {
        keep(next);
        say(id, next, kind === "move" ? "at" : "sized");
      } else if (!dropped) setSaid(t("dashboard.back", { title: titleOf(id) }));
    };
    const up = (lifted: PointerEvent) => {
      if (lifted.pointerId !== pointerId) return;
      now.now = { x: lifted.clientX, y: lifted.clientY };
      finish(true);
    };
    const cancel = (lost: PointerEvent) => { if (lost.pointerId === pointerId) finish(false); };
    const key = (pressed: globalThis.KeyboardEvent) => {
      if (pressed.key !== "Escape") return;
      pressed.preventDefault();
      finish(false);
    };
    now.end = () => {
      cancelAnimationFrame(now.frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
      grip.current = null;
      setHand(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    now.frame = requestAnimationFrame(scroll);
    grip.current = now;
    if (now.started) draw();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const direction = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as Record<string, Direction | undefined>)[event.key];
    if (!direction || hand) return;
    event.preventDefault();
    let next: HomeLayout;
    if (event.shiftKey) {
      const own = boxes(layout).find((box) => box.id === id)!;
      const wanted = { left: { w: own.w - 1 }, right: { w: own.w + 1 }, up: { h: own.h - 1 }, down: { h: own.h + 1 } }[direction];
      next = withTiling(layout, size(layout, rules, id, wanted, shown));
    } else next = step(layout, rules, shown, id, direction);
    if (next === layout) {
      setSaid(t("dashboard.edge", { title: titleOf(id) }));
      return;
    }
    refocus.current = id;
    keep(next);
    say(id, next, event.shiftKey ? "sized" : "at");
  };

  const hide = (id: string) => {
    keep(setHidden(layout, rules, id, true));
    setSaid(t("dashboard.hidden", { title: titleOf(id) }));
  };
  const show = (id: string) => {
    refocus.current = id;
    keep(setHidden(layout, rules, id, false));
    setSaid(t("dashboard.shown", { title: titleOf(id) }));
  };
  const reset = action("dashboard.reset", t("dashboard.reset"), () => keep(defaultLayout(rules)));
  const exportLayout = () => saveTextFile("spawnpoint-home-layout.json", serialiseLayout(layout, 2), "application/json");
  const importLayout = () => chooseFile("application/json,.json", (file) => {
    void (file.size > IMPORT_LIMIT ? Promise.resolve("") : file.text()).then((text) => {
      const read = readLayoutText(text, rules);
      if (read === null) toast(t("dashboard.importRefused"), "err");
      else keep(merge(read, rules));
    });
  });

  const resting = arrange(layout, shown);
  const hidden = layout.hidden.filter((id) => shown.has(id));
  const byId = new Map(cards.map((card) => [card.id, card]));

  // One menu in the page header: the hidden cards to show, the shown cards to hide, then the layout as a whole.
  const actions = wide && (
    <Overflow
      groups={[
        { label: t("dashboard.show"), actions: hidden.map((id) => action(`dashboard.show.${id}`, titleOf(id), () => show(id))) },
        { label: t("dashboard.hide"), actions: resting.map((box) => action(`dashboard.hide.${box.id}`, titleOf(box.id), () => hide(box.id))) },
        { actions: [reset, action("dashboard.export", t("dashboard.export"), exportLayout), action("dashboard.import", t("dashboard.import"), importLayout)] },
      ].filter((group) => group.actions.length > 0)}
      label={t("dashboard.layoutMenu")}
    />
  );

  if (resting.length === 0) {
    return { actions, body: <Grow><Card body="flush" label={label}><Empty action={reset} icon="view_sidebar" title={t("dashboard.empty")} /></Card></Grow> };
  }
  if (!wide) return { actions, body: <Stack cards={resting.map((box) => byId.get(box.id)!)} /> };

  // While a card is in the hand the grid draws the layout the drop would keep; at rest, the kept one.
  const drawnLayout = hand?.preview ?? layout;
  const drawn = arrange(drawnLayout, shown);
  const boxOf = new Map(drawn.map((box) => [box.id, box]));
  const foot = drawn.reduce((most, box) => Math.max(most, box.y + box.h), 0);
  // Whole pixels, counted from the grid's edge, so two cards that share a line meet it at the same pixel.
  const frame = (box: TileBox) => {
    const x = Math.round(box.x * stepX);
    return { x, y: box.y * stepY, w: Math.round((box.x + box.w) * stepX - measures.gap) - x, h: box.h * stepY - measures.gap };
  };
  const styleOf = (at: Readonly<{ x: number; y: number; w: number; h: number }>) => ({ transform: `translate(${at.x}px,${at.y}px)`, width: at.w, height: at.h });
  // A card is placed by its own translate and scale, so a card in the hand can shrink while it follows the pointer, and
  // glide and grow back into its place when it is let go.
  const cardStyle = (at: Readonly<{ x: number; y: number; w: number; h: number }>, lift?: Hand["float"], origin?: Readonly<{ ox: number; oy: number }> | null) => ({
    translate: `${at.x}px ${at.y}px`,
    width: at.w,
    height: at.h,
    ...(lift ? { scale: String(lift.scale) } : {}),
    ...(lift ?? origin ? { transformOrigin: `${(lift ?? origin)!.ox}px ${(lift ?? origin)!.oy}px` } : {}),
  });
  const slot = hand?.kind === "move" ? boxOf.get(hand.id) : undefined;
  // The cards keep one order in the document, the order the page gives them: a card that moved in the document would
  // lose its focus and start its drawn-once motion (a sparkline, a row's arrival) again.
  const ordered = cards.filter((card) => boxOf.has(card.id));
  const body = (
    <Grow>
      <div aria-label={label} className="c-dash-box" data-dragging={hand?.kind} data-layout="dashboard" ref={measure} role="group" /* NOSONAR a named region of cards; <fieldset> is for form controls */>
        <div className="c-dash" style={{ height: foot * stepY - measures.gap, minHeight: hand?.kind === "down" ? Math.max(hand.floor, foot * stepY - measures.gap) + FOOT_ROOM * stepY : hand?.floor }}>
          {ordered.map((card) => {
            const box = boxOf.get(card.id)!;
            const lifted = hand?.id === card.id ? hand : null;
            return (
              <div className="c-dash-item" data-card={card.id} data-lifted={lifted?.kind} key={card.id} onTransitionEnd={landing?.id === card.id ? (event) => { if (event.target === event.currentTarget && event.propertyName === "scale") setLanding(null); } : undefined} style={cardStyle(lifted?.float ?? frame(box), lifted?.float, landing?.id === card.id ? landing : null)}>
                <button
                  aria-describedby={hintId}
                  aria-label={t("dashboard.moveCard", { title: card.title })}
                  className="c-dash-grip"
                  // No tip while a card is in the hand: the card moves under the pointer, which reads as a new hover.
                  data-tip={hand ? undefined : t("dashboard.moveTip")}
                  onKeyDown={(event) => onKeyDown(event, card.id)}
                  onPointerDown={begin("move", card.id)}
                  type="button"
                >
                  <Icon name="drag_indicator" size={16} />
                </button>
                <PreviewFit.Provider value>
                  {card.block ? card.node : <InGrid.Provider value>{card.node}</InGrid.Provider>}
                </PreviewFit.Provider>
              </div>
            );
          })}
          {/* The lines a person moves: after a card's column, and under a card. Each is the gap it stands in; the foot
              of the last band has no gap under it, so its line is the band's last pixels and a gap's height below. */}
          {hand?.kind !== "move" && ordered.flatMap((card) => {
            const box = boxOf.get(card.id)!;
            const at = frame(box);
            const lines = linesOf(drawnLayout, card.id, shown);
            const last = box.y + box.h === foot;
            const active = hand?.id === card.id ? hand.kind : null;
            return [
              lines.across && <span aria-hidden="true" className="c-dash-line" data-active={active === "across" || undefined} data-axis="across" data-line={card.id} key={`${card.id}:across`} onPointerDown={begin("across", card.id)} style={styleOf({ x: at.x + at.w, y: at.y, w: measures.gap, h: at.h })} />,
              <span aria-hidden="true" className="c-dash-line" data-active={active === "down" || undefined} data-axis="down" data-foot={last || undefined} data-line={card.id} key={`${card.id}:down`} onPointerDown={begin("down", card.id)} style={styleOf({ x: at.x, y: at.y + at.h - (last ? measures.edge : 0), w: at.w, h: last ? measures.edge + measures.gap : measures.gap })} />,
            ];
          })}
          {slot && <div aria-hidden="true" className="c-dash-slot" style={styleOf(frame(slot))} />}
        </div>
        <span className="c-sr" id={hintId}>{t("dashboard.moveTip")} {t("dashboard.resizeTip")}</span>
        <span aria-live="polite" className="c-sr" role="status">{said}</span>
      </div>
    </Grow>
  );
  return { actions, body };
}

/** Under 1200px: the cards as bands in the layout's order, each at its content; the one that can grow is the `Grow`. */
function Stack({ cards }: Readonly<{ cards: readonly DashboardCard[] }>) {
  const grows = cards.some((card) => card.grows);
  return (
    <>
      {cards.map((card, index) => {
        const block = card.block ? card.node : <Grid kind="band">{card.node}</Grid>;
        if (card.grows) return <Grow key={card.id}>{block}</Grow>;
        // Where the card that grows is hidden, nothing can grow: the last block ends the page.
        if (!grows && index === cards.length - 1) return <Grow key={card.id} still>{block}</Grow>;
        return <Fragment key={card.id}>{block}</Fragment>;
      })}
    </>
  );
}
