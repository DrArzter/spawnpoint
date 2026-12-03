import type { NotificationLink } from "../../../../contract/notifications.ts";
import type { NotifyEvent } from "../topic.ts";

// The one way in for anything of ours (ADR-0113): an event on the bus with
// source `spawnpoint.notify`, its detail-type the topic and its detail this shape.
export const notifySource = "spawnpoint.notify";

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === "string") ? value as string[] : undefined;

function link(value: unknown): NotificationLink | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.gameId !== "string") return null;
  return { gameId: record.gameId, worldId: typeof record.worldId === "string" ? record.worldId : null };
}

/** The event a direct notification makes; the catalogue then checks its topic and arguments. */
export function directNotification(topic: string, detail: unknown, eventId: string, at: string): NotifyEvent {
  const record = typeof detail === "object" && detail !== null ? detail as Record<string, unknown> : {};
  const args = typeof record.args === "object" && record.args !== null && !Array.isArray(record.args)
    ? record.args as Record<string, string>
    : {};
  const identityIds = strings(record.identityIds);
  const exclude = strings(record.exclude);
  return {
    eventId, topic, at, args, link: link(record.link),
    ...(identityIds === undefined ? {} : { identityIds }),
    ...(exclude === undefined ? {} : { exclude }),
  };
}
