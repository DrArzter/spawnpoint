import { useCallback, useEffect, useMemo, useState } from "react";

import { failureKind, type Inbox, type InboxEntry } from "../api/contract";
import { useApi } from "../api/context";
import { routeHash } from "../routing";
import { action } from "./actions";
import type { Action } from "./actions";
import type { InboxModel, InboxRow, Loading } from "./models";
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
export function inboxRow(entry: InboxEntry, gameOf: (gameId: string) => Game | null, open: Action | null): InboxRow {
  const gameId = entry.link?.worldId ? entry.link.gameId : entry.topic.startsWith("worlds.") ? entry.args.game ?? null : null;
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

export function useInbox(revision: number, gameOf: (gameId: string) => Game | null): InboxModel {
  const api = useApi();
  const [unread, setUnread] = useState(0);
  const [shown, setShown] = useState(false);
  const [read, setRead] = useState<Loading<Inbox>>({ status: "loading" });
  // State, not a ref: closing clears it and the groups are drawn again at once.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const [opened, setOpened] = useState(0);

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
      setFresh(freshOf(inbox.entries));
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
      return inboxRow(entry, gameOf, link === null ? null : action(`inbox.open.${entry.id}`, t("inbox.open"), () => {
        close();
        window.location.hash = routeHash({ page: "worlds", accessTab: "users", gameId: link.gameId, worldId: link.worldId }).slice(1);
      }, { icon: "chevron_right" }));
    };
    const groups = inboxGroups(read.value.entries, fresh);
    return { status: "ready", value: { fresh: groups.fresh.map(row), earlier: groups.earlier.map(row) } };
  }, [read, fresh, gameOf, close]);

  return {
    open: action("inbox.show", unread > 0 ? t("inbox.openUnread", { count: unread }) : t("inbox.title"), () => setShown(true), { icon: "notifications" }),
    close: action("inbox.close", t("common.close"), close),
    shown,
    unread,
    rows,
  };
}
