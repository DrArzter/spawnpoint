import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type Ref } from "react";
import ReactGridLayout, { type Compactor, type Layout, type LayoutItem } from "react-grid-layout";

import { action } from "../../../core/actions";
import { chooseFile } from "../../../core/choose-file";
import { saveTextFile } from "../../../core/download";
import { arrange, COLUMNS, move, stretch, type Box, type Fit, type Kept, defaultLayout, loadLayout, MAX_H, merge, MIN_H, MIN_W, readLayoutText, resize, saveLayout, serialiseLayout, setHidden, step, type CardPlace, type CardRule, type Direction, type HomeLayout } from "../../../core/home-layout";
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

/** The grid's measures, from the tokens: a row of two line steps, and one line step between cards. */
function gridMeasures(): Readonly<{ row: number; gap: number }> {
  if (typeof getComputedStyle !== "function") return { row: 80, gap: 40 };
  const style = getComputedStyle(document.documentElement);
  return {
    row: Number.parseFloat(style.getPropertyValue("--c-dash-row")) || 80,
    gap: Number.parseFloat(style.getPropertyValue("--c-dash-line")) || 40,
  };
}

const toGrid = (places: readonly CardPlace[], rules: readonly CardRule[]): Layout =>
  places.map((place) => {
    const rule = rules.find((item) => item.id === place.id);
    return { i: place.id, x: place.x, y: place.y, w: place.w, h: place.h, minW: rule?.minW ?? MIN_W, minH: rule?.minH ?? MIN_H, maxH: MAX_H };
  });

/**
 * A page of cards a person arranges (ADR-0128): from 1200px a 12-column grid of 80px rows, one line step apart,
 * drawn by react-grid-layout. A card moves by a drag from its handle and resizes from its corner or its end and bottom
 * edges; the library pushes the cards it lands on down and moves cards up into free rows. The handle and the corner
 * show while the pointer is over the card or focus is in it, so a click or a scroll never moves a card. With the
 * keyboard the focused handle moves its card with the arrow keys and resizes it with Shift and the arrow keys. The
 * layout is kept in the browser for each identity. Reset, the hidden cards, Export and Import are one menu in the page
 * header. Under 1200px the cards stack in the layout's order and nothing moves. It gives a page its header actions and
 * its body: the body holds the page's one `Grow`.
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
  const [lifted, setLifted] = useState<Readonly<{ id: string; kind: "move" | "resize" }> | null>(null);
  const dragging = lifted?.kind ?? null;
  const [said, setSaid] = useState("");
  const { width, measure, element } = useMeasuredWidth(1200);
  const measures = useMemo(gridMeasures, [wide]);
  const column = (width - (COLUMNS - 1) * measures.gap) / COLUMNS;
  const refocus = useRef<string | null>(null);
  // The card the person last sized keeps that size on the screen: its neighbours stretch into the room it gave up.
  const sized = useRef<Kept | null>(null);
  const keepSized = (id: string, across: boolean, down: boolean) => {
    const before = sized.current?.id === id ? sized.current : null;
    sized.current = { id, across: across || Boolean(before?.across), down: down || Boolean(before?.down) };
  };
  // While a card is resized, and after, it keeps the sides the gesture changed, added to what it kept before.
  const resizeFrom = useRef<Kept | null>(null);
  const lockSized = (id: string, before: CardPlace, after: CardPlace | undefined) => {
    sized.current = resizeFrom.current;
    if (after && (before.w !== after.w || before.h !== after.h)) keepSized(id, before.w !== after.w, before.h !== after.h);
  };
  // Where the card in the hand lands, drawn as the drop will draw it: the same reading of the grid as the drop.
  const [slot, setSlot] = useState<Box | null>(null);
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

  const say = (id: string, next: HomeLayout, what: "at" | "sized") => {
    const place = arrange(next, shown).find((item) => item.id === id);
    if (!place) return;
    setSaid(what === "at"
      ? t("dashboard.at", { title: titleOf(id), column: place.x + 1, row: place.y + 1 })
      : t("dashboard.sized", { title: titleOf(id), columns: place.w, rows: place.h }));
  };

  // One engine. The library follows the pointer and runs the grid's compactor at every step of a gesture; ours ignores
  // the library's own pushing and returns the layout the drop will keep, drawn as the grid draws it: our move or resize
  // from the card's place in the hand, then the stretch into the holes. So every card stands, while the card is in the
  // hand, where it stands after the drop. The card in the hand keeps its own size under the pointer; the marker shows
  // its place to be. At rest the compactor changes nothing: the layout it is given is already drawn.
  const gesture = useRef<Readonly<{ id: string; kind: "move" | "resize" }> | null>(null);
  const pointer = useRef<Readonly<{ x: number; y: number }> | null>(null);
  const shownLast = useRef<HomeLayout | null>(null);
  const latest = useRef({ layout, shown, rules, column, measures });
  latest.current = { layout, shown, rules, column, measures };

  useEffect(() => {
    const track = (event: PointerEvent) => { pointer.current = { x: event.clientX, y: event.clientY }; };
    window.addEventListener("pointermove", track, { capture: true, passive: true });
    window.addEventListener("pointerdown", track, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointermove", track, { capture: true });
      window.removeEventListener("pointerdown", track, { capture: true });
    };
  }, []);

  const compactor = useMemo<Compactor>(() => ({
    type: "vertical",
    allowOverlap: false,
    compact: (grid) => {
      const now = gesture.current;
      const item = now && grid.find((box) => box.i === now.id);
      if (!now || !item) return grid;
      const { layout: base, shown: seen, rules: given } = latest.current;
      const own = arrange(base, seen).find((place) => place.id === now.id);
      if (!own) return grid;
      const at = now.kind === "move" ? heldAt(own) : null;
      const next = now.kind === "resize" ? resize(base, seen, given, now.id, item.w, item.h) : move(base, seen, now.id, at?.x ?? item.x, at?.y ?? item.y, fitOf(now.id));
      shownLast.current = next;
      if (now.kind === "resize") lockSized(now.id, own, arrange(next, seen).find((place) => place.id === now.id));
      const drawn = stretch(toGrid(arrange(next, seen), given), sized.current);
      // The marker where the card in the hand lands, set in the same pass that draws the rest.
      const landed = drawn.find((box) => box.i === now.id) ?? null;
      setSlot((was) => (was && landed && was.x === landed.x && was.y === landed.y && was.w === landed.w && was.h === landed.h ? was : landed));
      // Every card, the one in the hand too, at the place and size the drop gives: the grid never holds an overlap, so
      // a drop that changes nothing leaves nothing on top of another card.
      return drawn;
    },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps -- it reads the latest state through refs

  // Where the card in the hand stands, from the pointer and where it was taken: the library's own reading clamps by the
  // card's drawn width, which the stretch changes at every step.
  const grab = useRef<Readonly<{ col: number; row: number }> | null>(null);
  const cellOf = () => {
    const { column: step, measures: sizes } = latest.current;
    const grid = element()?.querySelector(".c-dash")?.getBoundingClientRect();
    if (!grid || !pointer.current) return null;
    return { col: (pointer.current.x - grid.left) / (step + sizes.gap), row: (pointer.current.y - grid.top) / (sizes.row + sizes.gap) };
  };
  const heldAt = (own: CardPlace) => {
    const cell = cellOf();
    if (!cell || !grab.current) return null;
    return { x: Math.max(0, Math.min(COLUMNS - own.w, Math.round(cell.col - grab.current.col))), y: Math.max(0, Math.round(cell.row - grab.current.row)) };
  };

  // The pointer's cell, and the cards as the grid draws them before the gesture without the one in the hand: the gaps
  // the person sees.
  const fitOf = (id: string): Fit | undefined => {
    const { layout: base, shown: seen, rules: given, column: step, measures: sizes } = latest.current;
    const grid = element()?.querySelector(".c-dash")?.getBoundingClientRect();
    if (!grid || !pointer.current) return undefined;
    const others = stretch(toGrid(arrange(base, seen), given), sized.current).filter((box) => box.i !== id);
    const least = given.find((rule) => rule.id === id)?.minW ?? MIN_W;
    return { pointer: { col: (pointer.current.x - grid.left) / (step + sizes.gap), row: (pointer.current.y - grid.top) / (sizes.row + sizes.gap) }, others, least };
  };

  const begin = (kind: "move" | "resize") => (_grid: Layout, item: LayoutItem | null) => {
    if (!item) return;
    if (kind === "resize") resizeFrom.current = sized.current;
    const cell = cellOf();
    grab.current = cell ? { col: cell.col - item.x, row: cell.row - item.y } : null;
    gesture.current = { id: item.i, kind };
    shownLast.current = null;
    setLifted({ id: item.i, kind });
  };

  // The drop keeps what the grid drew last; a gesture with no step keeps the layout.
  const settle = (what: "at" | "sized") => () => {
    const next = shownLast.current;
    const id = gesture.current?.id;
    gesture.current = null;
    shownLast.current = null;
    setLifted(null);
    setSlot(null);
    if (next && id && next !== layout) {
      keep(next);
      say(id, next, what);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const direction = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as Record<string, Direction | undefined>)[event.key];
    if (!direction || dragging) return;
    event.preventDefault();
    let next: HomeLayout;
    if (event.shiftKey) {
      const place = arrange(layout, shown).find((item) => item.id === id)!;
      const sizes = { left: [place.w - 1, place.h], right: [place.w + 1, place.h], up: [place.w, place.h - 1], down: [place.w, place.h + 1] } as const;
      next = resize(layout, shown, rules, id, sizes[direction][0], sizes[direction][1]);
    } else next = step(layout, shown, id, direction);
    if (next === layout) {
      setSaid(t("dashboard.edge", { title: titleOf(id) }));
      return;
    }
    refocus.current = id;
    if (event.shiftKey) keepSized(id, direction === "left" || direction === "right", direction === "up" || direction === "down");
    keep(next);
    say(id, next, event.shiftKey ? "sized" : "at");
  };

  const hide = (id: string) => {
    keep(setHidden(layout, id, true));
    setSaid(t("dashboard.hidden", { title: titleOf(id) }));
  };
  const show = (id: string) => {
    refocus.current = id;
    keep(setHidden(layout, id, false));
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

  const places = arrange(layout, shown);
  const hidden = layout.cards.filter((card) => card.hidden && shown.has(card.id));
  const byId = new Map(cards.map((card) => [card.id, card]));

  // One menu in the page header: the hidden cards to show, the shown cards to hide, then the layout as a whole.
  const actions = wide && (
    <Overflow
      groups={[
        { label: t("dashboard.show"), actions: hidden.map((card) => action(`dashboard.show.${card.id}`, titleOf(card.id), () => show(card.id))) },
        { label: t("dashboard.hide"), actions: places.map((place) => action(`dashboard.hide.${place.id}`, titleOf(place.id), () => hide(place.id))) },
        { actions: [reset, action("dashboard.export", t("dashboard.export"), exportLayout), action("dashboard.import", t("dashboard.import"), importLayout)] },
      ].filter((group) => group.actions.length > 0)}
      label={t("dashboard.layoutMenu")}
    />
  );

  if (places.length === 0) {
    return { actions, body: <Grow><Card body="flush" label={label}><Empty action={reset} icon="view_sidebar" title={t("dashboard.empty")} /></Card></Grow> };
  }
  if (!wide) return { actions, body: <Stack cards={places.map((place) => byId.get(place.id)!)} /> };

  // The cards keep one order in the document, the order the page gives them: a card that moved in the document would
  // lose its focus and start its drawn-once motion (a sparkline, a row's arrival) again.
  const order = new Map(cards.map((card, index) => [card.id, index]));
  const drawn = [...places].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const body = (
    <Grow>
      <div aria-label={label} className="c-dash-box" data-dragging={dragging ?? undefined} data-layout="dashboard" ref={measure} role="group" /* NOSONAR a named region of cards; <fieldset> is for form controls */>
        <ReactGridLayout
          className="c-dash"
          placeholderProps={{ "data-slot": true }}
          dragConfig={{ handle: ".c-dash-grip", threshold: 3, enableUserSelectHack: false }}
          gridConfig={{ cols: COLUMNS, rowHeight: measures.row, margin: [measures.gap, measures.gap], containerPadding: [0, 0], maxRows: Infinity }}
          compactor={compactor}
          layout={stretch(toGrid(places, rules), sized.current)}
          onDragStart={begin("move")}
          onDragStop={settle("at")}
          onResizeStart={begin("resize")}
          onResizeStop={settle("sized")}
          resizeConfig={{
            handles: ["se", "e", "s"],
            enableUserSelectHack: false,
            handleComponent: (axis, ref) => <span aria-hidden="true" className="c-dash-size" data-axis={axis} data-tip={axis === "se" ? t("dashboard.resizeTip") : undefined} ref={ref as Ref<HTMLSpanElement>} />,
          }}
          width={width}
        >
          {drawn.map((place) => {
            const card = byId.get(place.id)!;
            return (
              <div className="c-dash-item" data-card={place.id} data-lifted={lifted?.id === place.id ? lifted.kind : undefined} key={place.id}>
                <button
                  aria-describedby={hintId}
                  aria-label={t("dashboard.moveCard", { title: card.title })}
                  className="c-dash-grip"
                  data-tip={t("dashboard.moveTip")}
                  onKeyDown={(event) => onKeyDown(event, place.id)}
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
        </ReactGridLayout>
        {slot && (
          <div
            aria-hidden="true"
            className="c-dash-slot"
            style={{
              transform: `translate(${slot.x * (column + measures.gap)}px, ${slot.y * (measures.row + measures.gap)}px)`,
              width: slot.w * column + (slot.w - 1) * measures.gap,
              height: slot.h * measures.row + (slot.h - 1) * measures.gap,
            }}
          />
        )}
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
