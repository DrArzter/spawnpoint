import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import type { Action } from "../../../core/actions";
import type { ShellModel } from "../../../core/models";
import type { StatusDescriptor } from "../../../core/status";
import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import type { Game } from "../../../model";
import { Empty } from "./Empty";
import { NAV_KEYS } from "./Frame";
import { GameGlyph } from "./GameGlyph";
import { Status } from "./Status";
import { t } from "../../../i18n";

type Group = "go" | "worlds" | "actions";

const GROUP_LABELS: Readonly<Record<Group, () => string>> = { go: () => t("shell.go"), worlds: () => t("common.worlds"), actions: () => t("common.actions") };

type Option = Readonly<{
  key: string;
  group: Group;
  label: string;
  icon: IconName;
  href?: string;
  action?: Action;
  status?: StatusDescriptor;
  /** A world's game: its mark stands in the icon's place, as in every list across games. */
  game?: Game;
  /** The letter that goes here after G, shown as key caps. */
  keys?: string;
}>;

const pageIcons: Readonly<Record<string, IconName>> = { worlds: "public", releases: "inventory", access: "group" };

// What the palette offers, from what the shell model holds. A world's verbs
// are asked for only while it is open, so a closed palette holds no Action.
export function paletteOptions(model: ShellModel): Option[] {
  const go: Option[] = [];
  if (model.overview) go.push({ key: "go.home", group: "go", label: t("shell.home"), icon: "home", href: model.overview.href, keys: NAV_KEYS.home });
  for (const item of model.navigation) {
    if (item.id === "profile" || item.id === "settings") continue;
    go.push({ key: `go.${item.id}`, group: "go", label: item.label, icon: pageIcons[item.id] ?? "chevron_right", href: item.href, keys: NAV_KEYS[item.id] });
    if (item.id === "access") {
      go.push(
        { key: "go.access.roles", group: "go", label: t("shell.accessRoles"), icon: "admin_panel_settings", href: "#/access/roles" },
        { key: "go.access.notifications", group: "go", label: t("shell.accessMyNotifications"), icon: "notifications", href: "#/access/notifications" },
      );
    }
  }
  go.push(
    { key: "go.profile", group: "go", label: t("common.profile"), icon: "person", href: "#/profile", keys: NAV_KEYS.profile },
    { key: "go.settings", group: "go", label: t("common.settings"), icon: "settings", href: "#/settings/appearance" },
  );
  const refresh = model.refreshAction?.();
  if (refresh) go.push({ key: "go.refresh", group: "go", label: refresh.label, icon: "refresh", action: refresh });
  const worlds = model.worlds ?? [];
  const places: Option[] = worlds.map((world) => ({ key: `world.${world.id}`, group: "worlds", label: world.name, icon: "public", href: world.href, status: world.status, game: model.scope.game }));
  const verbs: Option[] = worlds.flatMap((world) => {
    const actions = model.worldActions?.(world.id);
    if (!actions) return [];
    return [actions.session, ...(actions.invite ? [actions.invite] : [])].map((item) => ({
      key: `act.${world.id}.${item.id}`, group: "actions" as const, label: `${item.label} ${world.name}`, icon: item.icon ?? "chevron_right", action: item,
    }));
  });
  return [...go, ...places, ...verbs];
}

const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

function matches(option: Option, query: string): boolean {
  const text = `${option.label} ${GROUP_LABELS[option.group]()}`.toLowerCase();
  return wordsOf(query).every((word) => text.includes(word));
}

/** `label` cut into runs, each marked when it holds a word of the query, so a row shows why it matched. */
export function hitRuns(label: string, query: string): readonly Readonly<{ text: string; hit: boolean }>[] {
  const lower = label.toLowerCase();
  const marked = new Array<boolean>(label.length).fill(false);
  for (const word of wordsOf(query)) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) marked.fill(true, at, at + word.length);
  }
  const runs: { text: string; hit: boolean }[] = [];
  for (let index = 0; index < label.length; index += 1) {
    const last = runs.at(-1);
    if (last && last.hit === marked[index]) last.text += label[index];
    else runs.push({ text: label[index]!, hit: marked[index]! });
  }
  return runs;
}

// A refused verb ranks below the ones that can run.
function ranked(options: readonly Option[]): Option[] {
  return [...options].sort((a, b) => Number(a.action?.disabled === true) - Number(b.action?.disabled === true));
}

/**
 * Search and run: places and the scoped game's worlds, and each world's own
 * Start, Stop and Invite. A refused verb shows its reason, shakes on Enter
 * and announces the reason; it never runs.
 */
export function Palette({ model, onClose }: Readonly<{ model: ShellModel; onClose: () => void }>) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [refused, setRefused] = useState<{ key: string; hint: string; at: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const all = useMemo(() => paletteOptions(model), [model]);
  const shown = query.trim() === "" ? all : ranked(all.filter((option) => matches(option, query)));
  const groups = (["go", "worlds", "actions"] as const).map((group) => ({ group, options: shown.filter((option) => option.group === group) })).filter((group) => group.options.length > 0);
  const flat = groups.flatMap((group) => group.options);
  const at = Math.min(active, Math.max(flat.length - 1, 0));

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  useEffect(() => { document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" }); }, [at, listId]);

  const run = (option: Option | undefined) => {
    if (!option) return;
    if (option.action?.disabled) {
      setRefused({ key: option.key, hint: option.action.hint ?? t("common.unavailable"), at: Date.now() });
      return;
    }
    onClose();
    if (option.action) option.action.run();
    else if (option.href) window.location.hash = option.href.replace(/^#/, "");
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length > 0) setActive((at + (event.key === "ArrowDown" ? 1 : flat.length - 1)) % flat.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(flat[at]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  let index = -1;
  return (
    <>
      <div aria-hidden="true" className="c-palette-scrim" onPointerDown={onClose} />
      <div aria-label={t("shell.searchRun")} aria-modal="true" className="c-palette" role="dialog" /* NOSONAR the palette keeps focus in its input and draws its own scrim; <dialog> would take focus */>
        <div className="c-palette-input">
          <Icon name="search" size={20} />
          <input
            aria-activedescendant={flat.length > 0 ? `${listId}-${at}` : undefined}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded="true"
            aria-label={t("shell.searchRun2")}
            autoComplete="off"
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={onKey}
            placeholder={t("shell.searchRun2")}
            ref={input}
            role="combobox"
            spellCheck={false}
            value={query}
          />
          <kbd>Esc</kbd>
        </div>
        <div aria-label={t("shell.results")} className="c-palette-list" id={listId} role="listbox">
          {groups.map(({ group, options }) => (
            <div aria-label={GROUP_LABELS[group]()} className="c-palette-set" key={group} role="group">
              <div aria-hidden="true" className="c-palette-group">{GROUP_LABELS[group]()}</div>
              {options.map((option) => {
                index += 1;
                const mine = index;
                const disabled = option.action?.disabled === true;
                return (
                  <div // NOSONAR options are chosen through aria-activedescendant; focus stays on the input
                    aria-disabled={disabled || undefined}
                    aria-selected={mine === at}
                    className={cx("c-palette-option", refused?.key === option.key && "c-palette-refused")}
                    data-action={option.action?.id}
                    id={`${listId}-${mine}`}
                    key={refused?.key === option.key ? `${option.key}:${refused.at}` : option.key}
                    onMouseDown={(event) => { event.preventDefault(); run(option); }}
                    onMouseMove={() => setActive(mine)}
                    role="option"
                  >
                    <span className="c-palette-icon">{disabled ? <Icon name="lock" size={18} /> : option.game ? <GameGlyph game={option.game} size="sm" /> : <Icon name={option.icon} size={18} />}</span>
                    <span className="c-palette-label">{hitRuns(option.label, query).map((run, order) => run.hit ? <mark className="c-palette-hit" key={order}>{run.text}</mark> : run.text)}</span>
                    <span className="c-palette-end">
                      {disabled && <span className="c-palette-why">{option.action?.hint}</span>}
                      {option.status && <Status status={option.status} />}
                      {option.keys && <span aria-hidden="true" className="c-palette-keys"><kbd>G</kbd><kbd>{option.keys.toUpperCase()}</kbd></span>}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          {flat.length === 0 && <Empty icon="search" size="sm" title={t("common.noMatches")} />}
        </div>
        <div aria-live="assertive" className="c-sr">{refused?.hint}</div>
      </div>
    </>
  );
}
