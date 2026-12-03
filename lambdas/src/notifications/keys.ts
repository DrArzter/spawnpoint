// The notifications table's key shapes (ADR-0113): one builder each, used by
// every reader and writer.

export type NotificationKey = Readonly<{ pk: string; sk: string }>;

export const eventKey = (eventId: string): NotificationKey => ({ pk: `EVENT#${eventId}`, sk: "EVENT" });

export const inboxPartition = (identityId: string): string => `INBOX#${identityId}`;

/** Newest first when read backwards: the time leads the sort key. */
export const inboxKey = (identityId: string, at: string, eventId: string): NotificationKey =>
  ({ pk: inboxPartition(identityId), sk: `${at}#${eventId}` });

/** An entry's id on the wire is its sort key, which is unique in its person's inbox. */
export const inboxEntryKey = (identityId: string, entryId: string): NotificationKey =>
  ({ pk: inboxPartition(identityId), sk: entryId });

export const ENTRY_ID = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z#[A-Za-z0-9_-]{1,128}$/;

/** How long an event and its entries are kept. */
export const notificationLifetimeSeconds = 30 * 24 * 60 * 60;
