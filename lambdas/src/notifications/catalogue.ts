import { accessTopics } from "./topics/access.ts";
import { alarmTopics } from "./topics/alarms.ts";
import { costTopics } from "./topics/costs.ts";
import { hostTopics } from "./topics/hosts.ts";
import { releaseTopics } from "./topics/releases.ts";
import { worldTopics } from "./topics/worlds.ts";
import type { NotifyEvent, Topic } from "./topic.ts";

/** Every topic the deployment can say, as its modules declare them (ADR-0113). */
export const topics: readonly Topic[] = [
  ...worldTopics, ...hostTopics, ...releaseTopics, ...accessTopics, ...costTopics, ...alarmTopics,
];

const byId: ReadonlyMap<string, Topic> = new Map(topics.map((entry) => [entry.id, entry]));

export function topicById(id: string): Topic | null {
  return byId.get(id) ?? null;
}

const MAX_ARG = 300;

/** Why an event does not fit its topic, or null when it fits. */
export function refusal(event: NotifyEvent, found: Topic | null): "unknown_topic" | "invalid_args" | "no_recipients" | null {
  if (found === null) return "unknown_topic";
  const allowed = new Set([...found.args, ...(found.optionalArgs ?? [])]);
  const keys = Object.keys(event.args);
  if (keys.some((key) => !allowed.has(key))) return "invalid_args";
  if (found.args.some((key) => typeof event.args[key] !== "string" || event.args[key] === "")) return "invalid_args";
  if (Object.values(event.args).some((value) => typeof value !== "string" || value.length > MAX_ARG)) return "invalid_args";
  if ("self" in found.audience && (event.identityIds ?? []).length === 0) return "no_recipients";
  return null;
}
