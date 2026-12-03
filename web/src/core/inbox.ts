import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { failureKind, type Inbox, type InboxEntry } from "../api/contract";
import { useApi } from "../api/context";
import { routeHash } from "../routing";
import { action } from "./actions";
import type { InboxModel, InboxRow, Loading } from "./models";
import { notificationStatus, notificationText } from "./notification-text";
import { t } from "../i18n";

/**
 * The notification inbox (ADR-0113). The count is read on arrival and on every
 * reload message (`revision`); the entries when the panel opens, which also
 * marks them read. What was unread at that moment stays under New until the
 * panel closes, so the reader still sees what was new.
 */
export function useInbox(revision: number, gameName: (gameId: string) => string | null): InboxModel {
  const api = useApi();
  const [unread, setUnread] = useState(0);
  const [shown, setShown] = useState(false);
  const [read, setRead] = useState<Loading<Inbox>>({ status: "loading" });
  const fresh = useRef<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.loadInbox().then((inbox) => { if (!cancelled) setUnread(shown ? 0 : inbox.unread); }).catch(() => undefined);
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
      fresh.current = new Set(inbox.entries.filter((entry) => !entry.read).map((entry) => entry.id));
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
    fresh.current = new Set();
    setShown(false);
  }, []);
  const rows = useMemo((): InboxModel["rows"] => {
    if (read.status !== "ready") return read;
    const row = (entry: InboxEntry): InboxRow => {
      const link = entry.link;
      return {
        id: entry.id,
        text: notificationText(entry, gameName),
        status: notificationStatus(entry.severity),
        at: entry.at,
        open: link === null ? null : action(`inbox.open.${entry.id}`, t("inbox.open"), () => {
          close();
          window.location.hash = routeHash({ page: "worlds", accessTab: "users", gameId: link.gameId, worldId: link.worldId }).slice(1);
        }, { icon: "chevron_right" }),
      };
    };
    const entries = read.value.entries;
    return { status: "ready", value: {
      fresh: entries.filter((entry) => fresh.current.has(entry.id)).map(row),
      earlier: entries.filter((entry) => !fresh.current.has(entry.id)).map(row),
    } };
  }, [read, gameName, close]);

  return {
    open: action("inbox.show", unread > 0 ? t("inbox.openUnread", { count: unread }) : t("inbox.title"), () => setShown(true), { icon: "notifications" }),
    close: action("inbox.close", t("common.close"), close),
    shown,
    unread,
    rows,
  };
}
