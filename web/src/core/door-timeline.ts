import type { InboxEntry } from "../api/contract";
import { hostStatus, type StatusDescriptor } from "./status";
import { formatUptime } from "../lib/format";
import { t } from "../i18n";

/*
 * The front door's example (open item 2): one timeline drives the world's state, its host, the budget meter and the
 * inbox, so they always agree. Each tick is one second on screen and stands for some minutes of a world's life.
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

/** What one tick stands for in the example's life, by step: a start takes minutes, a run hours. */
const MINUTES_PER_TICK: Readonly<Record<DoorStep, number>> = { cold: 15, starting: 1, running: 15, stopped: 15 };
/** The share of the month's budget an hour of host time takes, and what earlier runs used. */
const BUDGET_PERCENT_PER_HOUR = 2;
const BUDGET_BEFORE = 18;

/** The tick the example holds under reduced motion: running, with its host time and budget counted. */
export const DOOR_STILL_TICK = DOOR_STEPS[0]!.ticks + DOOR_STEPS[1]!.ticks + 4;

export type DoorFrame = Readonly<{
  step: DoorStep;
  status: StatusDescriptor;
  /** The world's host follows the world: starting while it starts, running while it runs, else stopped. */
  hostState: "starting" | "running" | "stopped";
  host: StatusDescriptor;
  /** The host's time in this run, in seconds of the example's life; 0 while the host is not running. */
  hostSeconds: number;
  /** The month's budget used so far, in percent: what earlier runs used, plus this run's host time once it has run. */
  budgetPercent: number;
  /** The inbox, newest first: what each step of this run said, timed by the example's clock, then older entries. */
  inbox: readonly InboxEntry[];
}>;

/** Where a tick falls: its step, and the example's minutes from the loop's start to the tick and to each step's start. */
function clockAt(tick: number): Readonly<{ step: DoorStep; minutes: number; began: Readonly<Record<DoorStep, number>> }> {
  const at = ((tick % DOOR_TICKS) + DOOR_TICKS) % DOOR_TICKS;
  const began = { cold: 0, starting: 0, running: 0, stopped: 0 };
  let minutes = 0;
  let index = 0;
  let step: DoorStep = "cold";
  for (const item of DOOR_STEPS) {
    began[item.step] = minutes;
    for (let into = 0; into < item.ticks; into += 1) {
      if (index === at) step = item.step;
      if (index < at) minutes += MINUTES_PER_TICK[item.step];
      index += 1;
    }
  }
  return { step, minutes, began };
}

const STATUS: Readonly<Record<DoorStep, () => StatusDescriptor>> = {
  // Before this run the world is stopped, as the inbox's earlier runs say.
  cold: () => ({ kind: "off", label: t("common.stopped") }),
  starting: () => ({ kind: "progress", label: t("world.starting") }),
  running: () => ({ kind: "ok", label: t("world.online") }),
  stopped: () => ({ kind: "off", label: t("common.stopped") }),
};

const HOST: Readonly<Record<DoorStep, DoorFrame["hostState"]>> = { cold: "stopped", starting: "starting", running: "running", stopped: "stopped" };

/** What Host running shows: the host's time from 0:00:00 while it runs, else a dash; read from the host's state. */
export function doorHostTime(frame: DoorFrame, now: number = Date.now()): string {
  if (frame.hostState !== "running") return "—";
  return formatUptime(new Date(now - frame.hostSeconds * 1000).toISOString(), now) ?? "—";
}

/** One frame of the example at a tick: every part read from the same step and the same clock. */
export function doorFrame(tick: number, world: string, game: string, now: number = Date.now()): DoorFrame {
  const { step, minutes, began } = clockAt(tick);
  const order = DOOR_STEPS.map((item) => item.step);
  const reached = (target: DoorStep) => order.indexOf(step) >= order.indexOf(target);
  // Host time counts from the running step's start; once stopped, the run's time is spent, in the budget only.
  const ranMinutesOf = (): number => {
    if (step === "running") return minutes - began.running;
    return step === "stopped" ? began.stopped - began.running : 0;
  };
  const ranMinutes = ranMinutesOf();
  const hostState = HOST[step];
  const hostOf = (): DoorFrame["host"] => {
    if (hostState === "starting") return { kind: "progress", label: t("landing.hostLaunching") };
    return hostState === "running" ? hostStatus("running") : { kind: "off", label: t("landing.hostShutDown") };
  };
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const entry = (id: string, topic: string, severity: InboxEntry["severity"], message: string, args: Record<string, string>, minutesAgo: number): InboxEntry =>
    ({ id, topic, severity, message, args, link: null, at: at(minutesAgo), read: true });
  // Each step of this run that has begun says so, at the minute it began.
  const said: InboxEntry[] = [];
  if (reached("stopped")) said.push(entry("run-stopped", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, minutes - began.stopped));
  if (reached("running")) said.push(entry("run-started", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, minutes - began.running));
  if (reached("starting")) said.push(entry("run-starting", "worlds.starting", "info", "notification.worldsStarting", { game, world }, minutes - began.starting));
  // The earlier runs, older than any loop of this one.
  const older = [
    entry("o1", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.3" }, 60 * 26),
    entry("o2", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, 60 * 30),
    entry("o3", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.2" }, 60 * 72),
    entry("o4", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, 60 * 74),
    entry("o5", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.1" }, 60 * 160),
    entry("o6", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, 60 * 170),
    entry("o7", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, 60 * 174),
    entry("o8", "worlds.started", "success", "notification.worldsStarted", { game, world, address: "play.example.test" }, 60 * 220),
    entry("o9", "worlds.stopped_idle", "info", "notification.worldsStoppedIdle", { game, world }, 60 * 226),
    entry("o10", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.0" }, 60 * 300),
  ];
  return {
    step,
    status: STATUS[step](),
    hostState,
    // The host's own words, never the world's (a state is said once in a card): Launching, Running, Shut down.
    host: hostOf(),
    hostSeconds: hostState === "running" ? ranMinutes * 60 : 0,
    budgetPercent: BUDGET_BEFORE + (ranMinutes / 60) * BUDGET_PERCENT_PER_HOUR,
    inbox: [...said, ...older],
  };
}
