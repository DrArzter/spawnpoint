import { useCallback, useEffect, useMemo, useState } from "react";

import { failureKind, type Inbox, type InboxEntry } from "../api/contract";
import { useApi } from "../api/context";
import { routeHash } from "../routing";
import { action } from "./actions";
import type { Action } from "./actions";
import type { AlarmView, InboxModel, InboxRow, Loading } from "./models";
import { alarmGuide, alarmState, alarmStateLabel } from "./alarm-text";
import type { Game } from "../model";
import { entrySeverity, notificationStatus, notificationText } from "./notification-text";
import { t } from "../i18n";

/** What was unread when the panel opened stays under New; the rest is Earlier. */
export function inboxGroups<T extends Readonly<{ id: string }>>(entries: readonly T[], fresh: ReadonlySet<string>): Readonly<{ fresh: T[]; earlier: T[] }> {
  return { fresh: entries.filter((entry) => fresh.has(entry.id)), earlier: entries.filter((entry) => !fresh.has(entry.id)) };
}

/** The ids a read shows under New: the entries that were still unread. */
export function freshOf(entries: readonly Readonly<{ id: string; read: boolean }>[]): ReadonlySet<string> {
  return new Set(entries.filter((entry) => !entry.read).map((entry) => entry.id));
}

/**
 * The notification inbox (ADR-0113). The count is read on arrival and on every
 * reload message (`revision`); the entries when the panel opens, which also
 * marks them read. What was unread at that moment stays under New until the
 * panel closes, so the reader still sees what was new.
 */
/**
 * One inbox row from one entry, for the inbox and for the front door's example alike. An entry about a world carries
 * its game, whose mark stands before the words (owner rule): from its link, else from a world topic's `game`.
 */
function entryGameId(entry: InboxEntry): string | null {
  if (entry.link?.worldId) return entry.link.gameId;
  return entry.topic.startsWith("worlds.") ? entry.args.game ?? null : null;
}

export function inboxRow(entry: InboxEntry, gameOf: (gameId: string) => Game | null, open: Action | null): InboxRow {
  const gameId = entryGameId(entry);
  return {
    id: entry.id,
    text: notificationText(entry, (id) => gameOf(id)?.displayName ?? null),
    status: notificationStatus(entrySeverity(entry)),
    game: gameId === null ? null : gameOf(gameId),
    topic: entry.topic,
    at: entry.at,
    open,
  };
}

function isExplainedAlarm(entry: InboxEntry): boolean {
  return entry.topic === "alarms.state_changed" && alarmGuide(entry.args.alarm ?? "") !== null;
}

const ALARM_TONE = { raised: "warning", resolved: "ok", noData: "info" } as const;

/** An alarm entry as its drawer shows it, or null for an alarm the panel cannot explain. */
export function alarmView(entry: InboxEntry, close: Action): AlarmView | null {
  const name = entry.args.alarm ?? "";
  const guide = alarmGuide(name);
  if (guide === null) return null;
  const state = alarmState(entry.args.state ?? "");
  return { name, problem: guide.problem, status: { kind: ALARM_TONE[state], label: alarmStateLabel(state) }, at: entry.at, meaning: guide.meaning, steps: guide.steps, where: guide.where, close };
}

export function useInbox(revision: number, gameOf: (gameId: string) => Game | null): InboxModel {
  const api = useApi();
  const [unread, setUnread] = useState(0);
  const [shown, setShown] = useState(false);
  const [read, setRead] = useState<Loading<Inbox>>({ status: "loading" });
  // State, not a ref: closing clears it and the groups are drawn again at once.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const [opened, setOpened] = useState(0);
  const [alarmEntry, setAlarmEntry] = useState<InboxEntry | null>(null);

  useEffect(() => {
    let cancelled = false;
    // The count and the entries arrive together, so the root Home shows them without the panel; nothing is marked read here.
    api.loadInbox().then((inbox) => {
      if (cancelled) return;
      setUnread(shown ? 0 : inbox.unread);
      if (!shown) setRead({ status: "ready", value: inbox });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [revision]);

  useEffect(() => {
    if (!shown) return;
    let cancelled = false;
    // An inbox read before stays in place while the new read runs, so the
    // panel opens on what it showed last time instead of a placeholder.
    setRead((current) => (current.status === "ready" ? current : { status: "loading" }));
    api.loadInbox().then((inbox) => {
      if (cancelled) return;
      // An entry that arrives while the panel is open joins what was new; nothing leaves New before the panel closes.
      setFresh((current) => new Set([...current, ...freshOf(inbox.entries)]));
      setRead({ status: "ready", value: inbox });
      setUnread(0);
      if (inbox.unread > 0) api.markInboxRead({ all: true }).catch(() => undefined);
    }).catch((error: unknown) => {
      if (cancelled) return;
      setRead({ status: "error", error: error instanceof Error ? error.message : t("inbox.couldNotLoad"), kind: failureKind(error), retry: action("inbox.retry", t("common.tryAgain"), () => setOpened((value) => value + 1)) });
    });
    return () => { cancelled = true; };
  }, [shown, opened, revision]);

  // What was new is new only until the panel closes; on the next open the
  // kept entries all read as earlier until the new read says what is new.
  const close = useCallback(() => {
    setFresh(new Set());
    setShown(false);
  }, []);
  const rows = useMemo((): InboxModel["rows"] => {
    if (read.status !== "ready") return read;
    const row = (entry: InboxEntry): InboxRow => {
      const link = entry.link;
      // An alarm the panel can explain opens its drawer; the inbox closes, so one drawer stands at a time.
      if (link === null && isExplainedAlarm(entry)) {
        return inboxRow(entry, gameOf, action(`inbox.open.${entry.id}`, t("inbox.open"), () => {
          close();
          setAlarmEntry(entry);
        }, { icon: "chevron_right" }));
      }
      return inboxRow(entry, gameOf, link === null ? null : action(`inbox.open.${entry.id}`, t("inbox.open"), () => {
        close();
        window.location.hash = routeHash({ page: "worlds", accessTab: "users", gameId: link.gameId, worldId: link.worldId }).slice(1);
      }, { icon: "chevron_right" }));
    };
    const groups = inboxGroups(read.value.entries, fresh);
    return { status: "ready", value: { fresh: groups.fresh.map(row), earlier: groups.earlier.map(row) } };
  }, [read, fresh, gameOf, close]);

  const alarm = useMemo(() => (alarmEntry === null ? null : alarmView(alarmEntry, action("alarm.close", t("common.close"), () => setAlarmEntry(null)))), [alarmEntry]);

  return {
    alarm,
    open: action("inbox.show", unread > 0 ? t("inbox.openUnread", { count: unread }) : t("inbox.title"), () => setShown(true), { icon: "notifications" }),
    close: action("inbox.close", t("common.close"), close),
    shown,
    unread,
    rows,
  };
}
