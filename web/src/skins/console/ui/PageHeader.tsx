// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { Icon } from "../../../icons";
import { t } from "../../../i18n";
import { GameName } from "./GameGlyph";

// The controls that stand in the actions row, a labelled menu's button in place of its wrapper.
const ROW_ITEMS = ":scope > .c-btn, :scope > .c-menu-btn > .c-btn, :scope > .c-overflow:not(.c-menu-btn)";

/**
 * Whether the row's controls need more than its width at their whole labels.
 * A cut label counts at its whole width, so the answer is the same before and
 * after the row is marked tight.
 */
export function rowIsTight(row: Readonly<{ width: number; gap: number; items: readonly Readonly<{ width: number; cut: number }>[] }>): boolean {
  const natural = row.items.reduce((sum, item) => sum + item.width + item.cut, 0) + row.gap * Math.max(0, row.items.length - 1);
  return natural > row.width + 0.5;
}

/** Marks the phone's actions row tight when its labels cannot all be whole, so only then do the later ones truncate. */
function useTightRow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const items = [...row.querySelectorAll<HTMLElement>(ROW_ITEMS)].map((item) => {
        const label = item.querySelector<HTMLElement>(":scope > span:not(.c-sr)");
        return { width: item.getBoundingClientRect().width, cut: label ? label.scrollWidth - label.clientWidth : 0 };
      });
      const tight = rowIsTight({ width: row.clientWidth, gap: Number.parseFloat(getComputedStyle(row).columnGap) || 0, items });
      if (tight !== (row.dataset.tight !== undefined)) {
        if (tight) row.dataset.tight = "";
        else delete row.dataset.tight;
      }
    };
    // One observer for the header's life; a control that comes, goes or changes its label is observed again.
    const observer = new ResizeObserver(check);
    const watch = () => {
      observer.disconnect();
      observer.observe(row);
      for (const item of row.querySelectorAll(ROW_ITEMS)) observer.observe(item);
      check();
    };
    const changes = new MutationObserver(watch);
    changes.observe(row, { childList: true, subtree: true, characterData: true });
    watch();
    return () => {
      changes.disconnect();
      observer.disconnect();
    };
  }, []);
  return ref;
}

// Its own part, so the observers start when the row itself mounts.
function PageActions({ children }: Readonly<{ children: ReactNode }>) {
  const row = useTightRow();
  return <div className="c-page-actions" ref={row}>{children}</div>;
}

/** The game segment: the game itself, drawn as its mark and its name (`GameName`). It is hidden where the top bar already names the game. */
export type Crumb = Readonly<{ label: string; href: string; game?: Parameters<typeof GameName>[0]["game"] }>;

/**
 * The page header. The breadcrumb is the title: earlier segments are quiet
 * links on the title's baseline, the last one is the h1 with its count.
 * Status and chips follow the title; actions sit at the end edge on the same
 * line, and the title truncates to make room. On a phone the trail becomes one
 * back button and the actions take a row of their own.
 */
export function PageHeader({ trail = [], title, count, lead, after, actions, level = 1 }: Readonly<{
  trail?: readonly Crumb[];
  title: string;
  /** The title's heading level: 2 only for a page shown inside another page (the front door's stage), which keeps the one h1. */
  level?: 1 | 2;
  count?: number;
  lead?: ReactNode;
  after?: ReactNode;
  actions?: ReactNode;
}>) {
  const back = trail.at(-1);
  const Title = level === 1 ? "h1" : "h2";
  return (
    <header className="c-page-header" data-from="760" data-layout="one-line spread" data-tip-side="bottom">
      <div className="c-page-title">
        {back && (
          <a aria-label={t("ui.backBackLabel", { backLabel: back.label })} className="c-page-back" href={back.href}>
            <Icon name="arrow_back" size={20} />
          </a>
        )}
        {lead}
        <nav aria-label={t("ui.breadcrumb")} className="c-crumbs" data-layout="crumbs">
          {trail.map((crumb) => (
            <span className={crumb.game ? "c-crumb c-crumb-game" : "c-crumb"} key={`${crumb.href} ${crumb.label}`}>
              {crumb.game ? <GameName game={crumb.game} href={crumb.href} /> : <a href={crumb.href}>{crumb.label}</a>}
              <span aria-hidden="true" className="c-crumb-sep">/</span>
            </span>
          ))}
          <Title aria-current="page" tabIndex={-1} data-cut={title}>
            {title}
            {count !== undefined && <span className="c-count">{count}</span>}
          </Title>
        </nav>
        {after}
      </div>
      {actions && <PageActions>{actions}</PageActions>}
    </header>
  );
}
