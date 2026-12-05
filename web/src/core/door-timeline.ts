import type { InboxEntry } from "../api/contract";
import type { StatusDescriptor } from "./status";
import { t } from "../i18n";

/*
 * The front door's example (open item 2): one timeline drives the world's state, its host, the budget meter and the
 * inbox, so they always agree. Each tick is one second on screen and stands for EXAMPLE_MINUTES of a world's life.
 */

export type DoorStep = "cold" | "starting" | "running" | "stopped";

/** The steps in order and how many ticks each holds; running longest, so its host time and budget are seen to count. */
export const DOOR_STEPS: readonly Readonly<{ step: DoorStep; ticks: number }>[] = [
  { step: "cold", ticks: 3 },
  { step: "starting", ticks: 3 },
  { step: "running", ticks: 8 },
  { step: "stopped", ticks: 3 },
];

export const DOOR_TICKS = DOOR_STEPS.reduce((sum, item) => sum + item.ticks, 0);

/** One tick on screen, in milliseconds. */
export const DOOR_TICK_MS = 1000;

/** What one running tick stands for, and the share of the month's budget an hour of host time takes. */
const EXAMPLE_MINUTES = 15;
const BUDGET_PERCENT_PER_HOUR = 2;

/** The tick the example holds under reduced motion: running, with its host time and budget counted. */
export const DOOR_STILL_TICK = DOOR_STEPS[0]!.ticks + DOOR_STEPS[1]!.ticks + 4;

export type DoorFrame = Readonly<{
  step: DoorStep;
  status: StatusDescriptor;
  /** Whether the world's host runs: only while the world runs (a fleet host is launched for it). */
  hostRunning: boolean;
  /** The host's time in this run, in seconds of the example's life. */
  hostSeconds: number;
  /** The month's budget used so far, in percent: host time at a fixed rate, on top of what earlier runs used. */
  budgetPercent: number;
  /** The inbox, newest first: what each step said so far in this run, then the older entries. */
  inbox: readonly InboxEntry[];
}>;

function stepAt(tick: number): Readonly<{ step: DoorStep; into: number }> {
  let rest = ((tick % DOOR_TICKS) + DOOR_TICKS) % DOOR_TICKS;
  for (const item of DOOR_STEPS) {
    if (rest < item.ticks) return { step: item.step, into: rest };
    rest -= item.ticks;
  }
  return { step: "cold", into: 0 };
}

const STATUS: Readonly<Record<DoorStep, () => StatusDescriptor>> = {
  cold: () => ({ kind: "absent", label: t("world.notCreated") }),
  starting: () => ({ kind: "progress", label: t("world.starting") }),
  running: () => ({ kind: "ok", label: t("world.online") }),
  stopped: () => ({ kind: "off", label: t("common.stopped") }),
};

/** One frame of the example at a tick: every part read from the same step and the same host time. */
export function doorFrame(tick: number, world: string, game: string, now: number = Date.now()): DoorFrame {
  const { step, into } = stepAt(tick);
  const runningTicks = step === "running" ? into + 1 : step === "stopped" ? DOOR_STEPS[2]!.ticks : 0;
  const hostSeconds = runningTicks * EXAMPLE_MINUTES * 60;
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const entry = (id: string, topic: string, severity: InboxEntry["severity"], message: string, args: Record<string, string>, minutes: number): InboxEntry =>
    ({ id, topic, severity, message, args, link: null, at: at(minutes), read: true });
  // What this run said, newest first: each step that has begun adds its entry.
  const said: InboxEntry[] = [];
  if (step === "stopped") said.push(entry("run-stopped", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, 0));
  if (step === "running" || step === "stopped") said.push(entry("run-started", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, 1));
  if (step !== "cold") said.push(entry("run-starting", "worlds.starting", "info", "notification.worldsStarting", { game, world }, 2));
  const older = [
    entry("o1", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.3" }, 60 * 26),
    entry("o2", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, 60 * 30),
    entry("o3", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.2" }, 60 * 72),
    entry("o4", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, 60 * 74),
    entry("o5", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.1" }, 60 * 160),
  ];
  return {
    step,
    status: STATUS[step](),
    hostRunning: step === "running",
    hostSeconds,
    budgetPercent: 18 + (hostSeconds / 3600) * BUDGET_PERCENT_PER_HOUR,
    inbox: [...said, ...older],
  };
}
