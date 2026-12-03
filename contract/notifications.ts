// The notification inbox on the wire (ADR-0113). An entry names its topic and
// the arguments of its message; the panel words it from its own catalogue.

export type NotificationSeverity = "info" | "success" | "warning" | "critical";

/** The record an entry is about, so the panel can open it. */
export type NotificationLink = Readonly<{ gameId: string; worldId: string | null }>;

export type InboxEntry = Readonly<{
  id: string;
  topic: string;
  severity: NotificationSeverity;
  /** The message id in the panel's catalogue. */
  message: string;
  args: Readonly<Record<string, string>>;
  link: NotificationLink | null;
  at: string;
  read: boolean;
}>;

export type Inbox = Readonly<{ entries: readonly InboxEntry[]; unread: number }>;

/** Marks entries read: the listed ones, or every unread one. */
export type MarkRead = Readonly<{ ids: readonly string[] }> | Readonly<{ all: true }>;
