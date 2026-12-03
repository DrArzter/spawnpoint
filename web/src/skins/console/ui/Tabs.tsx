import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { MOTION, reducedMotion } from "./motion";
import { canTransition, runTransition } from "./transition";

import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { Settle } from "./Settle";

export type TabItem<Id extends string> = Readonly<{ id: Id; label: string; count?: number; icon?: IconName }>;

/** The id of a tab's panel, so a page can name its TabPanel. */
export function tabPanelId(prefix: string, id: string): string {
  return `${prefix}-panel-${id}`;
}

function tabId(prefix: string, id: string): string {
  return `${prefix}-tab-${id}`;
}

/** The tab an arrow, Home or End key moves to from tab `at`; undefined for any other key. */
function tabForKey<Id extends string>(tabs: readonly TabItem<Id>[], at: number, key: string): TabItem<Id> | undefined {
  switch (key) {
    case "ArrowRight": return tabs[(at + 1) % tabs.length];
    case "ArrowLeft": return tabs[(at - 1 + tabs.length) % tabs.length];
    case "Home": return tabs[0];
    case "End": return tabs.at(-1);
    default: return undefined;
  }
}

/** The --c-ease curve, cubic-bezier(.22, 1, .36, 1): an ease-out quint, for a slide a timer drives. */
export function easeOut(t: number): number {
  return 1 - (1 - t) ** 5;
}

/**
 * Whether a strip should drop its tab icons: it overflows with them and fits
 * without them. `tabsWidth` (the tabs' extent) is measured as drawn, so a
 * compact strip adds the icons back to judge; the answer does not flip
 * between the two states.
 */
export function stripIsCompact({ tabsWidth, clientWidth, icons, iconSpace, compact }: Readonly<{
  tabsWidth: number; clientWidth: number; icons: number; iconSpace: number; compact: boolean;
}>): boolean {
  const bare = tabsWidth - (compact ? 0 : icons * iconSpace);
  return icons > 0 && bare <= clientWidth && bare + icons * iconSpace > clientWidth + 1;
}

/**
 * Tabs over one panel. The ink slides from the old tab to the new one (A3);
 * arrows, Home and End move between tabs; the active tab is kept in view and
 * the strip fades at its end edge while more tabs lie beyond it. A strip that
 * fits only without its icons drops them (data-compact) rather than hide a tab
 * under the fade; a strip that overflows anyway keeps them and scrolls.
 */
export function Tabs<Id extends string>({ label, prefix, tabs, value, onChange, end }: Readonly<{
  label: string;
  /** Unique per page: ties each tab to its panel. */
  prefix: string;
  tabs: readonly TabItem<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  /** Content at the end edge of the tab row. */
  end?: ReactNode;
}>) {
  const strip = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState(false);
  const [compact, setCompact] = useState(false);
  // The width one tab's icon and its gap take, measured while the icons show.
  const iconSpace = useRef(0);
  const select = useTabTransition(tabs, value, onChange, prefix);

  useLayoutEffect(() => {
    const row = strip.current;
    const active = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    const line = ink.current;
    if (!row || !active || !line) return;
    let frame = 0;
    let sliding = false;
    const place = () => {
      line.style.left = `${active.offsetLeft}px`;
      line.style.width = `${active.offsetWidth}px`;
    };
    // The strip glides only as far as the tab needs, and leaves the fade's
    // width beyond it so the next tab still shows.
    const fade = Number.parseFloat(getComputedStyle(row).getPropertyValue("--c-tab-fade")) || 0;
    const start = active.offsetLeft;
    const endEdge = start + active.offsetWidth;
    const left = start < row.scrollLeft ? start - fade
      : endEdge > row.scrollLeft + row.clientWidth - fade ? endEdge + fade - row.clientWidth
      : null;
    const to = { left: active.offsetLeft, width: active.offsetWidth, scroll: left ?? row.scrollLeft };
    const placed = line.dataset.placed !== undefined;
    line.dataset.placed = "";
    if (!placed || reducedMotion()) {
      place();
      row.scrollLeft = to.scroll;
    } else {
      // One clock for the ink and the strip (A3): moved apart, the strip's
      // scroll and the ink's slide drift the ink off its tab while both run.
      const from = { left: Number.parseFloat(line.style.left) || 0, width: Number.parseFloat(line.style.width) || 0, scroll: row.scrollLeft };
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - began) / MOTION["--c-d3"]);
        const eased = easeOut(t);
        line.style.left = `${from.left + (to.left - from.left) * eased}px`;
        line.style.width = `${from.width + (to.width - from.width) * eased}px`;
        row.scrollLeft = from.scroll + (to.scroll - from.scroll) * eased;
        sliding = t < 1;
        if (sliding) frame = window.requestAnimationFrame(step);
        else place();
      };
      sliding = true;
      frame = window.requestAnimationFrame(step);
    }
    const measure = () => {
      setMore(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
      const icon = row.querySelector<SVGElement>(".c-tab > svg");
      if (icon) iconSpace.current = icon.getBoundingClientRect().width + Number.parseFloat(getComputedStyle(active).columnGap || "0");
      const last = row.querySelector<HTMLElement>(".c-tab:last-of-type");
      setCompact(stripIsCompact({ tabsWidth: last ? last.offsetLeft + last.offsetWidth : 0, clientWidth: row.clientWidth, icons: tabs.filter((tab) => tab.icon).length, iconSpace: iconSpace.current, compact: row.dataset.compact !== undefined }));
    };
    measure();
    // A font that loads late or a resize changes the tab widths; the ink follows.
    // A running slide already ends on the tab; the observer's first notice must not cut it short.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { if (!sliding) place(); measure(); });
    resized?.observe(row);
    resized?.observe(active);
    row.addEventListener("scroll", measure);
    return () => { window.cancelAnimationFrame(frame); row.removeEventListener("scroll", measure); resized?.disconnect(); };
  }, [value, tabs]);

  // Icons coming or going move every tab; the ink takes its new place at once,
  // and the end fade is judged again on the new widths.
  useLayoutEffect(() => {
    const row = strip.current;
    const active = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    const line = ink.current;
    if (!row || !active || !line) return;
    setMore(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
    line.style.left = `${active.offsetLeft}px`;
    line.style.width = `${active.offsetWidth}px`;
  }, [compact]);

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((tab) => tab.id === value);
    const target = tabForKey(tabs, at, event.key);
    if (!target) return;
    event.preventDefault();
    select(target.id);
    strip.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(prefix, target.id))}`)?.focus();
  };

  return (
    <div className="c-tabrow">
      <div aria-label={label} className={cx("c-tabs", more && "c-tabs-more")} data-compact={compact || undefined} data-scroll="expected" onKeyDown={onKey} ref={strip} role="tablist" /* NOSONAR roving tabindex: the selected tab carries the tab stop */>
        {tabs.map((tab) => {
          const selected = tab.id === value;
          return (
            <button
              aria-controls={tabPanelId(prefix, tab.id)}
              aria-selected={selected}
              className="c-tab"
              id={tabId(prefix, tab.id)}
              key={tab.id}
              onClick={() => select(tab.id)}
              role="tab"
              tabIndex={selected ? 0 : -1}
              type="button"
            >
              {tab.icon && !compact && <Icon name={tab.icon} size={19} />}
              <span>{tab.label}</span>
              {tab.count !== undefined && <span className="c-tab-count">{tab.count}</span>}
            </button>
          );
        })}
        <span aria-hidden="true" className="c-tab-ink" data-layer="glyph" ref={ink} />
      </div>
      {end && <div className="c-tabrow-end">{end}</div>}
    </div>
  );
}

/** A tab switch (A3) runs as the panel's transition, sideways by the tab bar's order. */
function useTabTransition<Id extends string>(tabs: readonly TabItem<Id>[], value: Id, onChange: (id: Id) => void, prefix: string): (id: Id) => void {
  const arrived = useRef<{ id: Id; done: () => void } | null>(null);
  useLayoutEffect(() => {
    if (arrived.current?.id === value) arrived.current.done();
  }, [value]);
  return (id: Id) => {
    holdPageLength(document.getElementById(tabPanelId(prefix, value))?.parentElement ?? null);
    if (id === value || !canTransition()) {
      onChange(id);
      return;
    }
    const from = tabs.findIndex((tab) => tab.id === value);
    const to = tabs.findIndex((tab) => tab.id === id);
    runTransition("tab", to > from ? "forward" : "back", (done) => {
      arrived.current = { id, done: () => { arrived.current = null; done(); } };
      onChange(id);
    });
  };
}

/**
 * A shorter tab must not pull the page up under the reader. Before a switch,
 * the panel box keeps at least the height that lets the page stay where it is
 * scrolled; it is set, never cleared, so no step of the switch can shorten the
 * page and make the browser jump. The next switch sets it again from there.
 */
function holdPageLength(box: HTMLElement | null): void {
  if (!box) return;
  const top = box.getBoundingClientRect().top + window.scrollY;
  const below = document.documentElement.scrollHeight - (top + box.offsetHeight);
  const need = Math.ceil(window.scrollY + window.innerHeight - top - below);
  box.style.minHeight = need > 0 ? `${need}px` : "";
}

/** The panel of the active tab. Its content fades in as one block when the tab changes (A3). */
export function TabPanel({ prefix, id, children }: Readonly<{ prefix: string; id: string; children: ReactNode }>) {
  return (
    <Settle>
      <div aria-labelledby={tabId(prefix, id)} className="c-tabpanel" id={tabPanelId(prefix, id)} key={id} role="tabpanel" tabIndex={0}>
        {children}
      </div>
    </Settle>
  );
}
