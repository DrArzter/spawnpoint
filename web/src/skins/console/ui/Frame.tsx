import { useEffect, useRef, useState, type ReactNode } from "react";

import type { NavigationItem, ShellModel } from "../../../core/models";
import { Icon, type IconName } from "../../../icons";
import { CONSOLE_HOME_HASH } from "../../../routing";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { relativeTime } from "./Ago";
import { ActionButton } from "./ActionButton";
import { useNow } from "./Flashbar";
import { IconButton } from "./IconButton";
import { MOTION } from "./motion";
import { t } from "../../../i18n";

/*
 * The frame: the top bar, the rail at 760px and up, the bottom bar under it.
 * None of them moves on a page switch; only the page area does (A1).
 */

const icons: Readonly<Record<string, IconName>> = { home: "home", worlds: "public", releases: "inventory", access: "group", profile: "person", settings: "settings" };

/** The letter that follows G for each destination (the shortcuts dialog lists the same). */
export const NAV_KEYS: Readonly<Record<string, string>> = { home: "h", worlds: "w", releases: "r", access: "a", profile: "p" };

export type FrameItem = Readonly<{ key: string; label: string; href: string; current: boolean; badge?: number; divider?: boolean; /** Sits at the foot of the rail, apart from the pages. */ foot?: boolean }>;

/** The destinations, in rail order. Home is current on the overview; Worlds only on the list and a world's page. */
export function frameItems(model: ShellModel): FrameItem[] {
  const home = model.overview;
  const nav = (item: NavigationItem): FrameItem => ({
    key: item.id,
    label: item.label,
    href: item.href,
    current: item.current && !(item.id === "worlds" && home?.current),
    ...(item.id === "access" && typeof model.requests === "number" && model.requests > 0 ? { badge: model.requests } : {}),
    divider: item.id === "access",
  });
  const pages = model.navigation.filter((item) => item.id !== "profile" && item.id !== "settings").map(nav);
  return [
    ...(home ? [{ key: "home", label: t("shell.home"), href: home.href, current: home.current }] : []),
    ...pages,
    { key: "profile", label: t("common.profile"), href: "#/profile", current: model.page === "profile", divider: !pages.some((item) => item.key === "access") },
    // The gear ends the rail, at its foot (ADR-0127).
    { key: "settings", label: t("common.settings"), href: "#/settings/appearance", current: model.page === "settings", foot: true },
  ];
}

export function Mark() {
  return (
    <span aria-hidden="true" className="c-brand-mark">
      <svg fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
        <path d="M12 3 20.5 7.9v8.2L12 21l-8.5-4.9V7.9L12 3Z" opacity="0.4" />
        <path d="M12 3l8.5 4.9L12 12.8 3.5 7.9 12 3Z" />
      </svg>
    </span>
  );
}

function NavLink({ item, place, keys = false }: Readonly<{ item: FrameItem; place: "rail" | "bottom"; keys?: boolean }>) {
  const letter = NAV_KEYS[item.key];
  return (
    <a aria-current={item.current ? "page" : undefined} aria-keyshortcuts={letter ? `G ${letter.toUpperCase()}` : undefined} className={place === "rail" ? "c-rail-item" : "c-bottom-item"} href={item.href}>
      <span className="c-nav-icon">
        <span aria-hidden="true" className="c-nav-pill" data-layer="glyph" />
        {/* Its own transition layer, so the moving pill passes under it (A1n). */}
        <span className="c-nav-glyph" style={{ viewTransitionName: `c-${place}-${item.key}` }}><Icon name={icons[item.key] ?? "chevron_right"} size={20} /></span>
        {/* A24: after G, each destination shows the letter that goes to it. */}
        {keys && letter && <kbd aria-hidden="true" className="c-nav-key" data-layer="glyph">{letter.toUpperCase()}</kbd>}
      </span>
      <span className="c-nav-label">{item.label}</span>
      {item.badge !== undefined && <Badge count={item.badge} label={t("shell.badgeRequests", { badge: item.badge })} />}
    </a>
  );
}

/** `keys`: G was pressed, so each item shows its letter until the next key or the leader's time ends. */
export function Rail({ model, keys = false }: Readonly<{ model: ShellModel; keys?: boolean }>) {
  return (
    <nav aria-label={t("shell.mainNavigation")} className="c-rail">
      {frameItems(model).map((item) => (
        <span className="c-rail-slot" data-foot={item.foot || undefined} key={item.key}>
          {item.divider && <hr className="c-rail-divider" />}
          <NavLink item={item} keys={keys} place="rail" />
        </span>
      ))}
    </nav>
  );
}

export function BottomBar({ model }: Readonly<{ model: ShellModel }>) {
  return (
    <nav aria-label={t("shell.mainNavigation")} className="c-bottom">
      {frameItems(model).map((item) => <NavLink item={item} key={item.key} place="bottom" />)}
    </nav>
  );
}

/** Whether a refresh that was busy has landed: it is no longer busy and the load time moved on. */
export function refreshLanded(was: Readonly<{ busy: boolean; at: string | undefined }>, busy: boolean, at: string | undefined): boolean {
  return was.busy && !busy && at !== undefined && at !== was.at;
}

/**
 * The one Refresh: when this browser last loaded lives in its tooltip, not on the bar. A refresh the person asked for
 * that landed shows a check for a moment, as Copy does (A21), so a quick read still answers the press.
 */
function Refresh({ model }: Readonly<{ model: ShellModel }>) {
  const now = useNow(model.refreshedAtIso !== undefined);
  const refresh = model.refreshAction?.();
  const busy = refresh?.busy === true;
  const was = useRef({ busy, at: model.refreshedAtIso });
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (busy && !was.current.busy) was.current = { busy: true, at: model.refreshedAtIso };
    if (!busy && was.current.busy) {
      if (refreshLanded(was.current, busy, model.refreshedAtIso)) setLanded(true);
      was.current = { busy: false, at: model.refreshedAtIso };
    }
  }, [busy, model.refreshedAtIso]);
  useEffect(() => {
    if (!landed) return;
    const timer = window.setTimeout(() => setLanded(false), MOTION["--c-dwell-copy"]);
    return () => window.clearTimeout(timer);
  }, [landed]);
  if (!refresh) return null;
  const label = model.refreshedAtIso ? t("shell.refreshRefreshedAgo", { ago: relativeTime(model.refreshedAtIso, now) }) : refresh.label;
  return <ActionButton action={{ ...refresh, label, ...(landed ? { icon: "check" as const } : {}) }} className={landed ? "c-band-btn c-refresh-landed" : "c-band-btn"} iconOnly />;
}

/** The bell and its unread count (ADR-0113). A count that rises while the frame is open rings the bell once (A23). */
function Bell({ inbox }: Readonly<{ inbox: NonNullable<ShellModel["inbox"]> }>) {
  const [rung, setRung] = useState(false);
  return (
    <span className={rung ? "c-topbar-bell c-bell-rung" : "c-topbar-bell"} onAnimationEnd={(event) => { if (event.animationName === "c-bell-ring") setRung(false); }}>
      <IconButton data-action={inbox.open.id} icon="notifications" label={inbox.open.label} onClick={inbox.open.run} tone="band" />
      <Badge count={inbox.unread} onRise={() => setRung(true)} tone="band" />
    </span>
  );
}

/** The top bar: brand and game at the start; search, refreshed time, demo and the account at the end. No theme control (R7). */
export function TopBar({ model, scope, onSearch }: Readonly<{ model: ShellModel; scope: ReactNode; onSearch: () => void }>) {
  return (
    <header className="c-topbar" data-covers-top data-tip-side="bottom">
      <a className="c-brand" href={model.overview?.href ?? CONSOLE_HOME_HASH}>
        <Mark />
        <span className="c-brand-name">Spawnpoint</span>
      </a>
      {scope}
      <span className="c-topbar-gap" />
      <button aria-keyshortcuts="Control+K Meta+K /" className="c-search" onClick={onSearch} type="button">
        <Icon name="search" size={18} />
        <span className="c-search-text">{t("shell.search")}</span>
        <kbd>Ctrl K</kbd>
      </button>
      <IconButton className="c-search-icon" icon="search" label={t("shell.search")} onClick={onSearch} tone="band" />
      <Refresh model={model} />
      {/* The Owner's assistant opens over any page (ADR-0096). */}
      {model.assistant && <IconButton data-action={model.assistant.open.id} icon="bolt" label={model.assistant.open.label} onClick={model.assistant.open.run} tone="band" />}
      {/* The notification inbox (ADR-0113): its count on the bell, its entries in a panel. */}
      {model.inbox && <Bell inbox={model.inbox} />}
      {model.demo && <span className="c-demo">{t("shell.demo")}</span>}
      <button aria-label={model.openProfile.label} className="c-account" data-action={model.openProfile.id} data-tip={model.viewer.displayName} onClick={model.openProfile.run} type="button">
        <Avatar name={model.viewer.displayName} photoUrl={model.viewer.photoUrl} size="md" />
      </button>
    </header>
  );
}
