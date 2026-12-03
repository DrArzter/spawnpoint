import type { Permission } from "../access/domain.ts";
import { refusal, topicById } from "./catalogue.ts";
import { eventKey, inboxKey, notificationLifetimeSeconds } from "./keys.ts";
import type { NotifyEvent, Topic } from "./topic.ts";

/** Who holds a permission now, through their role or a direct grant. */
export type Audience = Readonly<{ holders: (permission: Permission) => Promise<readonly string[]> }>;

/** Where the router writes; each write is safe to repeat. */
export type NotificationStore = Readonly<{
  /** Writes an entry once; a repeat leaves the first, read or not. */
  putEntry: (item: Record<string, unknown>) => Promise<void>;
  putEvent: (item: Record<string, unknown>) => Promise<void>;
}>;

export type Routed =
  | Readonly<{ result: "routed"; topic: string; recipients: number }>
  | Readonly<{ result: "refused"; topic: string; reason: string }>;

async function recipients(found: Topic, event: NotifyEvent, audience: Audience): Promise<string[]> {
  const named = "self" in found.audience ? [...(event.identityIds ?? [])] : [...await audience.holders(found.audience.permission)];
  const excluded = new Set(event.exclude ?? []);
  return [...new Set(named)].filter((id) => !excluded.has(id));
}

/**
 * Writes one event and an inbox entry per recipient (ADR-0113). The entries go
 * first and the event last, so a retry after a crash finishes the entries,
 * and the event's write is the one the panel's reload follows.
 */
export async function route(event: NotifyEvent, audience: Audience, store: NotificationStore): Promise<Routed> {
  const found = topicById(event.topic);
  const refused = refusal(event, found);
  if (refused !== null || found === null) return { result: "refused", topic: event.topic, reason: refused ?? "unknown_topic" };
  const ttl = Math.floor(Date.parse(event.at) / 1000) + notificationLifetimeSeconds;
  const people = await recipients(found, event, audience);
  const shown = { topic: found.id, severity: found.severity, message: found.message, args: event.args, link: event.link, at: event.at };
  for (const identityId of people) {
    await store.putEntry({ ...inboxKey(identityId, event.at, event.eventId), entity_type: "NOTIFICATION_ENTRY", event_id: event.eventId, ...shown, ttl }); // NOSONAR sequential: a small audience, and each write is conditional
  }
  await store.putEvent({ ...eventKey(event.eventId), entity_type: "NOTIFICATION_EVENT", ...shown, recipients: people.length, ttl });
  return { result: "routed", topic: found.id, recipients: people.length };
}
