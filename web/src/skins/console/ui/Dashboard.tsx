import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { action } from "../../../core/actions";
import { chooseFile } from "../../../core/choose-file";
import { saveTextFile } from "../../../core/download";
import { arrange, defaultLayout, fill, fillRows, loadLayout, merge, move, readLayoutText, resize, saveLayout, serialiseLayout, setHidden, step, type CardPlace, type CardRule, type Direction, type HomeLayout } from "../../../core/home-layout";
import { Icon } from "../../../icons";
import { t } from "../../../i18n";
import { Card } from "./Card";
import { Empty } from "./Empty";
import { Grid, InGrid } from "./Grid";
import { MOTION, reducedMotion } from "./motion";
import { Overflow } from "./Overflow";
import { Grow } from "./Page";
import { useToast } from "./Toast";
import { PreviewFit } from "./TrackList";

/** From this width the cards stand on the grid and may be arranged; under it they stack (ADR-0128). */
const GRID_FROM = "(min-width: 1200px)";
/** The most an imported file may weigh; a layout is a few hundred bytes. */
const IMPORT_LIMIT = 64_000;
/** How near a screen edge a drag scrolls the page, and by how much a frame. */
const SCROLL_EDGE = 64;
const SCROLL_STEP = 14;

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

type Drag = {
  id: string;
  mode: "move" | "resize";
  /** The pointer that holds the card; another pointer neither moves nor drops it. */
  pointer: number;
  /** Where the pointer went down, in page coordinates, and where it is now on the screen. */
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  /** The card's box in the grid when the drag began. */
  left: number;
  top: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
  base: HomeLayout;
  next: HomeLayout;
};

/**
 * A page of cards a person arranges (ADR-0128): from 1200px a 12-column grid of 80px rows. A card moves by a drag
 * from its handle and resizes by a drag from its corner; both show while the pointer is over the card or focus is in
 * it, so a click or a scroll never moves a card. With the keyboard the focused handle moves its card with the arrow
 * keys and resizes it with Shift and the arrow keys. The layout is kept in the browser for each identity. Reset, the
 * hidden cards, Export and Import are one menu in the page header. Under 1200px the cards stack in the layout's
 * order and nothing moves. It gives a page its header actions and its body: the body holds the page's one `Grow`.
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
  const [preview, setPreview] = useState<HomeLayout | null>(null);
  const [dragging, setDragging] = useState<Readonly<{ id: string; mode: Drag["mode"] }> | null>(null);
  const [said, setSaid] = useState("");

  const dash = useRef<HTMLDivElement>(null);
  const items = useRef(new Map<string, HTMLElement>());
  const drag = useRef<Drag | null>(null);
  const before = useRef<Map<string, Readonly<{ left: number; top: number }>> | null>(null);
  const refocus = useRef<Readonly<{ id: string; reveal: boolean }> | null>(null);
  const titleOf = (id: string) => cards.find((card) => card.id === id)?.title ?? id;

  // Where every card stands now, read before a change, so each can glide from there to its new place.
  const capture = useCallback(() => {
    before.current = new Map([...items.current].map(([id, element]) => [id, { left: element.offsetLeft, top: element.offsetTop }]));
  }, []);

  const keep = useCallback((next: HomeLayout) => {
    capture();
    setKept({ identityId, layout: next });
    saveLayout(browserStore(), identityId, next, rules);
  }, [capture, identityId, rules]);

  // The dragged card follows the pointer from wherever the grid puts it now.
  const placeDragged = useCallback(() => {
    const current = drag.current;
    const element = current && items.current.get(current.id);
    if (!current || !element || current.mode !== "move") return;
    element.style.transform = `translate(${current.left + current.dx - element.offsetLeft}px, ${current.top + current.dy - element.offsetTop}px)`;
  }, []);

  // After every change: the dragged card keeps its place under the pointer, and every other card glides to its own.
  useLayoutEffect(() => {
    placeDragged();
    if (refocus.current !== null) {
      const element = items.current.get(refocus.current.id);
      const handle = element?.querySelector<HTMLElement>(".c-dash-grip");
      // A card moved by the keyboard, or one just shown, is brought into view; a dropped card is where the pointer is.
      if (element && refocus.current.reveal) element.scrollIntoView({ block: "nearest" });
      if (handle && document.activeElement !== handle) handle.focus({ preventScroll: true });
      refocus.current = null;
    }
    const was = before.current;
    before.current = null;
    if (was === null || reducedMotion()) return;
    for (const [id, element] of items.current) {
      const from = was.get(id);
      if (!from || (drag.current?.id === id && drag.current.mode === "move")) continue;
      const dx = from.left - element.offsetLeft;
      const dy = from.top - element.offsetTop;
      if (dx === 0 && dy === 0) continue;
      for (const running of element.getAnimations()) running.cancel();
      element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: MOTION["--c-d2"], easing: getComputedStyle(element).getPropertyValue("--c-ease").trim() || "ease-out" });
    }
  });

  const stepsOf = () => {
    const grid = dash.current!;
    const style = getComputedStyle(grid);
    // One step is a track and the gap after it.
    const gap = Number.parseFloat(style.columnGap) || 0;
    return { col: (grid.clientWidth + gap) / 12, row: (Number.parseFloat(style.getPropertyValue("--c-dash-row")) || 80) + (Number.parseFloat(style.rowGap) || 0) };
  };

  const track = () => {
    const current = drag.current;
    if (!current || !dash.current) return;
    const { col, row } = stepsOf();
    current.dx = current.clientX + window.scrollX - current.startX;
    current.dy = current.clientY + window.scrollY - current.startY;
    const rect = dash.current.getBoundingClientRect();
    const pointer = { col: (current.clientX - rect.left) / col, row: (current.clientY - rect.top) / row };
    const next = current.mode === "move"
      ? move(current.base, shown, current.id, (current.left + current.dx) / col, (current.top + current.dy) / row, { rules, pointer })
      : resize(current.base, shown, rules, current.id, (current.width + current.dx) / col, (current.height + current.dy) / row);
    if (serialiseLayout(next) !== serialiseLayout(current.next)) {
      current.next = next;
      capture();
      setPreview(next);
    }
    placeDragged();
  };

  const say = (id: string, next: HomeLayout, what: "at" | "sized") => {
    const places = arrange(next, shown);
    const place = places.find((item) => item.id === id);
    if (!place) return;
    setSaid(what === "at"
      ? t("dashboard.at", { title: titleOf(id), column: place.x + 1, row: place.y + 1 })
      : t("dashboard.sized", { title: titleOf(id), columns: place.w, rows: fillRows(places).get(id) ?? place.h }));
  };

  const endDrag = (commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    const element = items.current.get(current.id);
    capture();
    if (current.mode === "move" && element) {
      before.current?.set(current.id, { left: current.left + current.dx, top: current.top + current.dy });
      element.style.transform = "";
    }
    const next = commit ? current.next : current.base;
    if (next !== current.base) {
      setKept({ identityId, layout: next });
      saveLayout(browserStore(), identityId, next, rules);
      say(current.id, next, current.mode === "move" ? "at" : "sized");
    }
    setPreview(null);
    setDragging(null);
  };

  // A drag listens on the window: the grid re-orders nothing while a card moves, but a pointer may leave the card.
  const live = useRef({ track, endDrag });
  live.current = { track, endDrag };
  useEffect(() => {
    if (dragging === null) return;
    const onMove = (event: globalThis.PointerEvent) => {
      if (drag.current?.pointer !== event.pointerId) return;
      drag.current.clientX = event.clientX;
      drag.current.clientY = event.clientY;
      live.current.track();
    };
    const onUp = (event: globalThis.PointerEvent) => { if (drag.current?.pointer === event.pointerId) live.current.endDrag(true); };
    const onCancel = (event: globalThis.PointerEvent) => { if (drag.current?.pointer === event.pointerId) live.current.endDrag(false); };
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") live.current.endDrag(false); };
    let frame = requestAnimationFrame(function scroll() {
      const current = drag.current;
      if (current) {
        const top = dash.current ? Math.max(0, dash.current.getBoundingClientRect().top) : 0;
        let by = 0;
        if (current.clientY > window.innerHeight - SCROLL_EDGE) by = SCROLL_STEP;
        else if (current.clientY < Math.min(top, SCROLL_EDGE) + SCROLL_EDGE && window.scrollY > 0) by = -SCROLL_STEP;
        if (by !== 0) {
          window.scrollBy(0, by);
          live.current.track();
        }
      }
      frame = requestAnimationFrame(scroll);
    });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [dragging]);

  // Leaving the grid's width ends a drag.
  useEffect(() => {
    if (!wide && drag.current) live.current.endDrag(false);
  }, [wide]);

  // A move starts only on a drag from the handle, a resize only from the corner: a press elsewhere moves nothing.
  const onPointerDown = (event: PointerEvent<HTMLElement>, id: string, mode: Drag["mode"]) => {
    const element = items.current.get(id);
    if (event.button !== 0 || drag.current || !element) return;
    // A pointer drag leaves focus where it was: a card that kept focus would keep its handles on after the drop.
    event.preventDefault();
    drag.current = {
      id, mode, pointer: event.pointerId,
      startX: event.clientX + window.scrollX, startY: event.clientY + window.scrollY, clientX: event.clientX, clientY: event.clientY,
      left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight,
      dx: 0, dy: 0, base: layout, next: layout,
    };
    setDragging({ id, mode });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const direction = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as Record<string, Direction | undefined>)[event.key];
    if (!direction || drag.current) return;
    event.preventDefault();
    let next: HomeLayout;
    if (event.shiftKey) {
      const places = arrange(layout, shown);
      const place = places.find((item) => item.id === id)!;
      // Growing starts from the rows the card fills now, so the first press already shows.
      const rows = fillRows(places).get(id) ?? place.h;
      const sizes = { left: [place.w - 1, place.h], right: [place.w + 1, place.h], up: [place.w, place.h - 1], down: [place.w, rows + 1] } as const;
      next = resize(layout, shown, rules, id, sizes[direction][0], sizes[direction][1]);
    } else next = step(layout, shown, id, direction);
    if (next === layout) {
      setSaid(t("dashboard.edge", { title: titleOf(id) }));
      return;
    }
    refocus.current = { id, reveal: true };
    keep(next);
    say(id, next, event.shiftKey ? "sized" : "at");
  };

  const hide = (id: string) => {
    keep(setHidden(layout, id, true));
    setSaid(t("dashboard.hidden", { title: titleOf(id) }));
  };
  const show = (id: string) => {
    refocus.current = { id, reveal: true };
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

  const places = arrange(preview ?? layout, shown);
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

  const boxes = fill(places);
  const boxOf = (place: CardPlace) => boxes.get(place.id) ?? place;
  const foot = Math.max(...places.map((place) => boxOf(place).y + boxOf(place).h));
  // The cards keep one order in the document, the order the page gives them: a card that moved in the document would
  // lose its focus and start its drawn-once motion (a sparkline, a row's arrival) again.
  const order = new Map(cards.map((card, index) => [card.id, index]));
  const drawn = [...places].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const area = (place: CardPlace): CSSProperties => {
    const box = boxOf(place);
    return { gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` };
  };
  const lifted = dragging?.mode === "move" ? places.find((place) => place.id === dragging.id) : undefined;
  const body = (
    <Grow>
      <div
        aria-label={label}
        className="c-dash"
        data-dragging={dragging?.mode}
        data-layout="dashboard"
        ref={dash}
        role="group" /* NOSONAR a named region of cards; <fieldset> is for form controls */
        style={{ gridTemplateRows: foot > 1 ? `repeat(${foot - 1}, var(--c-dash-row)) minmax(var(--c-dash-row), 1fr)` : "minmax(var(--c-dash-row), 1fr)" }}
      >
        {lifted && <div aria-hidden="true" className="c-dash-slot" style={area(lifted)} />}
        {drawn.map((place) => {
          const card = byId.get(place.id)!;
          return (
            <div
              className="c-dash-item"
              data-card={place.id}
              data-lifted={dragging?.id === place.id ? dragging.mode : undefined}
              key={place.id}
              ref={(element) => { if (element) items.current.set(place.id, element); else items.current.delete(place.id); }}
              style={area(place)}
            >
              <button
                aria-describedby={hintId}
                aria-label={t("dashboard.moveCard", { title: card.title })}
                className="c-dash-grip"
                data-tip={t("dashboard.moveTip")}
                onKeyDown={(event) => onKeyDown(event, place.id)}
                onPointerDown={(event) => onPointerDown(event, place.id, "move")}
                type="button"
              >
                <Icon name="drag_indicator" size={16} />
              </button>
              <PreviewFit.Provider value>
                {card.block ? card.node : <InGrid.Provider value>{card.node}</InGrid.Provider>}
              </PreviewFit.Provider>
              <span aria-hidden="true" className="c-dash-size" data-tip={t("dashboard.resizeTip")} onPointerDown={(event) => onPointerDown(event, place.id, "resize")} />
            </div>
          );
        })}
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
