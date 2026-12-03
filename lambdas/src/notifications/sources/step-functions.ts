import { CHILD_NAME, eventGame, type ExecutionEvent, type KnownGames } from "../../domain/notifications.ts";
import type { NotifyEvent } from "../topic.ts";

// Step Functions executions as topics (ADR-0113). The same judgement as the
// Telegram notifier: children are silent, since their parents say it, and a
// stop is news only when it failed.

type Said = Readonly<{ topic: string; args?: Record<string, string> }>;

const str = (record: Record<string, unknown> | null, key: string): string | null => {
  const value = record?.[key];
  return typeof value === "string" && value !== "" ? value : null;
};

const failed = (event: ExecutionEvent): boolean => event.status === "FAILED" || event.status === "TIMED_OUT" || event.status === "ABORTED";
const address = (event: ExecutionEvent): Record<string, string> => {
  const found = str(event.output, "connectionAddress") ?? str(event.output, "address");
  return found === null ? {} : { address: found };
};

function start(event: ExecutionEvent): Said | null {
  if (CHILD_NAME.test(event.name)) return null;
  const move = event.input?.move === true;
  if (event.status === "RUNNING") {
    const requester = str(event.input, "requestedBy");
    return move ? { topic: "worlds.moving" } : { topic: "worlds.starting", args: requester === null ? {} : { requester } };
  }
  if (event.status === "SUCCEEDED") return { topic: move ? "worlds.moved" : "worlds.started", args: address(event) };
  return { topic: move ? "worlds.move_failed" : "worlds.start_failed", args: { execution: event.name } };
}

function watchdog(event: ExecutionEvent): Said | null {
  if (event.status === "RUNNING") return null;
  if (failed(event)) return { topic: "worlds.watchdog_failed", args: { execution: event.name } };
  const status = str(event.output, "status");
  if (status === "stopped_idle") return { topic: "worlds.stopped_idle" };
  if (status === "stopped_session_cap") return { topic: "worlds.stopped_session_cap" };
  return null;
}

function stop(event: ExecutionEvent): Said | null {
  if (!failed(event)) return null;
  switch (event.error) {
    case "Spawnpoint.V2StaleSession":
      return null;
    case "Spawnpoint.V2StopRefusedPlayersOnline":
      return CHILD_NAME.test(event.name) ? null : { topic: "worlds.stop_cancelled" };
    case "Spawnpoint.HostActivityUnknown":
      return { topic: "worlds.host_activity_unknown", args: { execution: event.name } };
    default:
      return { topic: "worlds.stop_failed", args: { execution: event.name } };
  }
}

function promotion(event: ExecutionEvent): Said | null {
  if (CHILD_NAME.test(event.name)) return null;
  const release = str(event.input, "release") ?? "?";
  if (event.status === "RUNNING") return { topic: "releases.promoting", args: { release } };
  if (failed(event)) return { topic: "releases.promotion_failed", args: { release, execution: event.name } };
  const status = str(event.output, "status");
  if (status === "promoted") return { topic: "releases.promoted", args: { release } };
  if (status === "rolled_back") {
    const active = str(event.output, "active_release");
    return { topic: "releases.rolled_back", args: { release, ...(active === null ? {} : { active }) } };
  }
  return null;
}

function drain(event: ExecutionEvent): Said | null {
  if (!failed(event)) return null;
  return { topic: "hosts.drain_failed", args: { host: str(event.input, "hostId") ?? "?", execution: event.name } };
}

const SAYERS: Readonly<Record<string, (event: ExecutionEvent) => Said | null>> = {
  "spawnpoint-start-server": start,
  "spawnpoint-idle-watchdog": watchdog,
  "spawnpoint-stop-server": stop,
  "spawnpoint-promote-release": promotion,
  "spawnpoint-drain-host-v2": drain,
};

const WORLD_TOPICS = /^worlds\./;

/** The notification an execution's status change makes, or null when it says nothing. */
export function executionNotification(event: ExecutionEvent, eventId: string, at: string, games: KnownGames): NotifyEvent | null {
  const sayer = Object.hasOwn(SAYERS, event.machine) ? SAYERS[event.machine] : undefined;
  const said = sayer?.(event) ?? null;
  if (said === null) return null;
  if (!WORLD_TOPICS.test(said.topic)) return { eventId, topic: said.topic, at, args: said.args ?? {}, link: null };
  const game = eventGame(event, games);
  const world = str(event.input, "worldName");
  const worldId = str(event.input, "worldId");
  return {
    eventId, topic: said.topic, at,
    args: { game, ...(world === null ? {} : { world }), ...said.args },
    link: { gameId: game, worldId },
  };
}
