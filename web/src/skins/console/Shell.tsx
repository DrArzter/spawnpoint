import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { action } from "../../core/actions";
import type { ShellModel } from "../../core/models";
import { tabTraverse, traverse } from "../../routing";
import { useSnackbarQueue, type SnackbarQueue } from "../../components/ui/Snackbar";
import { cx } from "../../lib/cx";
import { ScopeSwitcher } from "./Scope";
import { tintClass } from "./ui/GameGlyph";
import { Dialog } from "./ui/Dialog";
import { AssistantPanel } from "./AssistantPanel";
import { AlarmPanel } from "./AlarmPanel";
import { InboxPanel } from "./InboxPanel";
import { Flashbar, type FlashItem } from "./ui/Flashbar";
import { BottomBar, NAV_KEYS, Rail, TopBar } from "./ui/Frame";
import { MOTION } from "./ui/motion";
import { canTransition, runTransition } from "./ui/transition";
import { Palette } from "./ui/Palette";
import { Layers } from "./ui/Layer";
import { ToastProvider } from "./ui/Toast";
import { t } from "../../i18n";

/*
 * The console frame. The bars never move; the page area is the one element a
 * page switch traverses (A1), its header holds still and cross-fades (A1h),
 * and the flashbar and toasts float above it with names of their own so they
 * take no part in it.
 */

function segments(hash: string): string[] {
  return hash.replace(/^#\/?/, "").split("?")[0]!.split("/");
}

/**
 * Which page an address shows. A page is a section and its game; a world's
 * page is one page whichever world it shows, and Access is one page whichever
 * tab or item it shows. A world's tab is not a page of its own.
 */
export function pageKey(hash: string): string {
  const [section = "", game = "", world = ""] = segments(hash);
  if (section === "access" || section === "profile" || section === "settings") return section;
  return `${section}/${game}${section === "worlds" && world ? "/world" : ""}`;
}

/** Which pane a split page shows: the world, or the Access tab and item. */
export function paneKey(hash: string): string {
  const [section = "", , world = ""] = segments(hash);
  if (section === "access" || section === "settings") return segments(hash).slice(1).join("/");
  return section === "worlds" ? world : "";
}

/** A1 for another page, A2 for another pane of the same page, nothing for a tab. */
export function transitionKind(from: string, to: string): "page" | "pane" | null {
  if (pageKey(from) !== pageKey(to)) return "page";
  return paneKey(from) !== paneKey(to) ? "pane" : null;
}

/**
 * The game a page belongs to, by its address: a game's Home, its Worlds and a world, its Releases. The root Home,
 * Access, Profile and Settings belong to no game.
 */
export function pageGame(hash: string): string | null {
  const [section = "", game = ""] = segments(hash);
  return (section === "home" || section === "worlds" || section === "releases") && game !== "" ? game : null;
}

const viewKey = (hash: string) => `${pageKey(hash)}|${paneKey(hash)}`;

/** Flashbar items: the game's running operations, then the outcomes the snackbar queue holds. */
export function flashItems(model: ShellModel, queue: SnackbarQueue, worldId: string | null): FlashItem[] {
  const operations: FlashItem[] = (model.flash?.operations ?? []).map((operation) => ({
    id: `op:${operation.id}`,
    kind: "busy",
    message: `${operation.label} · ${operation.worldName}`,
    // On the world's own page its hero shows the elapsed time (R3).
    ...(operation.worldId === worldId ? {} : { since: operation.startedAt, expectation: { expectedSeconds: operation.expectedSeconds, expectedSamples: operation.expectedSamples } }),
  }));
  const outcomes: FlashItem[] = queue.items.map((snack) => ({
    id: `snack:${snack.id}`,
    kind: snack.tone === "error" ? "err" : "ok",
    message: snack.message,
    onDismiss: () => queue.dismiss(snack.id),
  }));
  return [...operations, ...outcomes];
}

type Arrival = { from: string; resolve: () => void };

/** Moves to `href`; `arrived` runs when the view shown is no longer `from` (the target, or where it redirects). */
function navigateUntilArrived(arrived: RefObject<Arrival | null>, from: string, href: string, done: () => void): void {
  arrived.current = { from, resolve: () => { arrived.current = null; done(); } };
  window.location.hash = href.slice(1);
}

// A1: a link to another page swaps the page area inside a view transition that
// travels the way the hierarchy goes (data-direction, from `traverse`).
// A2: a link to another pane of a split page swaps only the pane (marked
// data-pane), so the list column stays still. The update resolves once the
// new view has rendered, so the old snapshot is never followed by a blank frame.
function usePageTransition(key: string) {
  const arrived = useRef<Arrival | null>(null);
  const shown = useRef(key);
  shown.current = key;
  useLayoutEffect(() => {
    const waiting = arrived.current;
    if (waiting && waiting.from !== key) {
      arrived.current = null;
      waiting.resolve();
    }
  });
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href^='#/']") : null;
      if (!link || !canTransition() || link.target || link.hasAttribute("download") || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = link.getAttribute("href")!;
      const kind = transitionKind(window.location.hash, href);
      // A link to the view already shown changes no view, so there is nothing to wait for.
      if (kind === null || viewKey(href) === shown.current || (kind === "pane" && !document.querySelector("[data-pane]"))) return;
      event.preventDefault();
      const direction = kind === "page" ? traverse(window.location.hash, href) : tabTraverse(window.location.hash, href);
      const from = shown.current;
      runTransition(kind, direction, (done) => navigateUntilArrived(arrived, from, href, done));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}

// Whether the navigation in progress goes back or forward through history. The
// Navigation API says so where a browser has it; elsewhere every move counts as
// a new one, so a page switch still starts at the top.
type HistoryNavigation = EventTarget & { addEventListener(type: "navigate", listener: (event: Event & { navigationType: string }) => void): void };
let traversing = false;
let watching = false;
function watchTraversal() {
  const navigation = (globalThis as { navigation?: HistoryNavigation }).navigation;
  if (watching || !navigation) return;
  watching = true;
  navigation.addEventListener("navigate", (event) => { traversing = event.navigationType === "traverse"; });
}

/**
 * Another page starts at the top; a tab or a pane of the same page keeps the
 * reader's place. Back and Forward keep the place the browser restores.
 */
export function startsAtTop(previousPage: string | null, page: string, traverse: boolean): boolean {
  return previousPage !== null && previousPage !== page && !traverse;
}

function useScrollReset(key: string) {
  const previous = useRef<string | null>(null);
  useLayoutEffect(watchTraversal, []);
  useLayoutEffect(() => {
    if (startsAtTop(previous.current, key, traversing)) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    previous.current = key;
    traversing = false;
  }, [key]);
}

const ARRIVAL = new Set(["c-rise", "c-reveal"]);

// A4 runs once, on the first view of a page in this session, and never inside
// a view change (the page already moves); it ends with its own motion, so a
// tab switch or another world on the same page does not run it again. The h1
// takes focus after a navigation, without a ring.
function useArrival(key: string, main: RefObject<HTMLElement | null>): boolean {
  const seen = useRef(new Set<string>());
  const [first, setFirst] = useState<string | null>(null);
  const initial = useRef(true);
  useLayoutEffect(() => {
    if (!seen.current.has(key)) {
      seen.current.add(key);
      if (document.documentElement.dataset.transition === undefined) setFirst(key);
    }
    if (initial.current) initial.current = false;
    else main.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [key, main]);
  // The flag stays while an arrival motion still runs (the cards' rise, the
  // Home bar's reveal), so none is cut short, and goes as soon as they end.
  useEffect(() => {
    const root = main.current;
    if (first === null || !root) return;
    let live = true;
    const arriving = root.getAnimations({ subtree: true }).filter((motion) => motion instanceof CSSAnimation && ARRIVAL.has(motion.animationName));
    // Ends with the last arrival motion; a page with none drops the flag at once.
    void Promise.allSettled(arriving.map((motion) => motion.finished)).then(() => { if (live) setFirst(null); });
    return () => { live = false; };
  }, [first, main]);
  return first === key;
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));
}

const SHORTCUTS: readonly (readonly [string, string])[] = [
  [t("shell.ctrlK"), t("shell.searchRun")],
  [t("shell.gThenHW"), t("shell.homeWorldsReleasesAccess")],
  [t("shell.n19"), t("shell.chooseGame")],
  ["?", t("shell.keyboardShortcuts")],
  ["Esc", t("common.close")],
];

/** Where "G then <letter>" goes, by the rail's own letters; undefined for a letter that names no page. */
function shortcutHref(model: ShellModel, letter: string): string | undefined {
  const page = Object.keys(NAV_KEYS).find((key) => NAV_KEYS[key] === letter);
  if (page === "home") return model.overview?.href;
  if (page === "profile") return "#/profile";
  return page === undefined ? undefined : model.navigation.find((item) => item.id === page)?.href;
}

/** `waiting` hears whether G waits for its letter, so the rail can show the letters (A24). */
function useShortcuts(model: ShellModel, openPalette: () => void, openKeys: () => void, waiting: (on: boolean) => void) {
  const latest = useRef(model);
  latest.current = model;
  useEffect(() => {
    let leader = 0;
    let timer = 0;
    // A held G keeps the letters on until it is let go; a tapped G waits for its letter as long as --c-leader.
    let held = false;
    const wait = (on: boolean, at = 0) => {
      leader = at;
      if (!on) held = false;
      window.clearTimeout(timer);
      if (on) timer = window.setTimeout(() => wait(false), MOTION["--c-leader"]);
      waiting(on);
    };
    const go = (letter: string) => {
      const current = latest.current;
      const href = shortcutHref(current, letter);
      if (href) window.location.hash = href.slice(1);
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        wait(false);
        openPalette();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || document.querySelector("dialog[open], .c-palette")) return;
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key)) return;
      const key = event.key.toLowerCase();
      // The keyboard's own repeat is not a new press: a repeated G only says that G is held.
      if (event.repeat) {
        if (leader && key === "g") { held = true; window.clearTimeout(timer); }
        return;
      }
      if (leader && (held || event.timeStamp - leader <= MOTION["--c-leader"])) {
        wait(false);
        go(key);
        return;
      }
      wait(false);
      if (key === "g") wait(true, event.timeStamp);
      else if (key === "/") { event.preventDefault(); openPalette(); }
      else if (key === "?") openKeys();
      else if (/^[1-9]$/.test(key)) {
        const game = latest.current.scope.games[Number(key) - 1];
        if (game) latest.current.scope.select(game.id);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (held && event.key.toLowerCase() === "g") wait(false);
    };
    const onBlur = () => { if (held) wait(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(timer);
    };
  }, [openPalette, openKeys, waiting]);
}

export function Shell({ model, children }: Readonly<{ model: ShellModel; children: ReactNode }>) {
  const [palette, setPalette] = useState(false);
  const [keys, setKeys] = useState(false);
  const main = useRef<HTMLElement>(null);
  const [hash, setHash] = useState(() => typeof window === "undefined" ? "" : window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const key = pageKey(hash);
  usePageTransition(viewKey(hash));
  useScrollReset(key);
  const first = useArrival(key, main);
  const openPalette = useMemo(() => () => setPalette(true), []);
  const openKeys = useMemo(() => () => setKeys(true), []);
  const [leading, setLeading] = useState(false);
  useShortcuts(model, openPalette, openKeys, setLeading);
  const queue = useSnackbarQueue();
  const parts = segments(hash);
  const worldId = parts[0] === "worlds" ? parts[2] ?? null : null;
  // A game's page stands on that game's ground: the dots at the page's top take its tint.
  const gameId = pageGame(hash);
  const ground = model.scope.games.find((game) => game.id === gameId);

  return (
    <ToastProvider>
      <Layers>
        <div className="c-app">
          <TopBar model={model} onSearch={openPalette} scope={<ScopeSwitcher model={model.scope} />} />
          <div className={cx("c-body", ground && tintClass(ground.presentation.tint))}>
            <Rail keys={leading} model={model} />
            <main className="c-main" data-first={first || undefined} id="main" ref={main}>{children}</main>
          </div>
          <BottomBar model={model} />
          <Flashbar items={flashItems(model, queue, worldId)} />
          {palette && <Palette model={model} onClose={() => setPalette(false)} />}
          {model.assistant?.shown && <AssistantPanel model={model.assistant} />}
          {model.inbox?.shown && <InboxPanel model={model.inbox} />}
          {model.inbox?.alarm && <AlarmPanel alarm={model.inbox.alarm} />}
          {keys && (
            <Dialog cancel={action("shortcuts.close", t("common.close"), () => setKeys(false))} title={t("shell.keyboardShortcuts")}>
              <dl className="c-keys">
                {SHORTCUTS.map(([combo, what]) => <div className="c-keys-row" key={combo}><dt>{what}</dt><dd><kbd>{combo}</kbd></dd></div>)}
              </dl>
            </Dialog>
          )}
        </div>
      </Layers>
    </ToastProvider>
  );
}
