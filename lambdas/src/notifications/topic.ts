import type { NotificationLink, NotificationSeverity } from "../../../contract/notifications.ts";
import type { Permission } from "../access/domain.ts";

/**
 * What can be said, declared once by the module that owns it (ADR-0113).
 * Every topic goes only to the inbox until a person turns on another channel.
 */
export type Topic = Readonly<{
  /** `<module>.<event>`, stable: stored entries and preferences name it. */
  id: string;
  module: string;
  /** A permission, so the Owner decides who hears what through roles; `self` names its recipients per event. */
  audience: Readonly<{ permission: Permission }> | Readonly<{ self: true }>;
  severity: NotificationSeverity;
  /** The message id in the panel's catalogue: `notification.` and the topic in camel case. */
  message: string;
  /** Arguments the message needs; every event of the topic carries them. */
  args: readonly string[];
  /** Arguments the message may use. */
  optionalArgs?: readonly string[];
}>;

/** One notification on its way in, from any source. */
export type NotifyEvent = Readonly<{
  /** Unique per event; a repeat of the same id changes nothing. */
  eventId: string;
  topic: string;
  at: string;
  args: Readonly<Record<string, string>>;
  link: NotificationLink | null;
  /** The recipients of a `self` topic. */
  identityIds?: readonly string[];
  /** Identities that never receive this event, such as the sender of an invitation. */
  exclude?: readonly string[];
}>;

/** A topic's message id, from its id: one spelling everywhere. */
export function topicMessage(id: string): string {
  const camel = id.replace(/[._]([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return `notification.${camel}`;
}

/** A topic with its message id derived from its id. */
export function topic(input: Omit<Topic, "message" | "module">): Topic {
  return { ...input, module: input.id.split(".")[0] ?? "", message: topicMessage(input.id) };
}
