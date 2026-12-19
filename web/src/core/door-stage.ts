import { useCallback, useEffect, useMemo, useState } from "react";

import { action, type Action } from "./actions";
import type { AddressFacts, Detail, OperationProgressModel, WorldGlance } from "./models";
import { hostStatus, sessionStatus, type StatusDescriptor } from "./status";
import { operationLabel } from "./worlds";
import { t } from "../i18n";

/*
 * The front door's stage: one session of one world, told by one timeline. Every part the front door shows (the
 * evening's rail, the hero's world, the world's page, the three ways in) reads the same frame, so they always
 * agree. A tick is one second on screen and stands for far more of the world's life: the clocks run as a time-lapse.
 */

/** The five beats of the evening, as the rail names them. */
export type StageChapter = "asks" | "wakes" | "join" | "leaves" | "sleeps";
export type StageState = "stopped" | "starting" | "running" | "stopping";
/** Who asked for the start: the panel's button, the Telegram bot's command or an agent's tool. */
export type StageWay = "panel" | "telegram" | "agent";

export const STAGE_CHAPTERS: readonly StageChapter[] = ["asks", "wakes", "join", "leaves", "sleeps"];
export const STAGE_WAYS: readonly StageWay[] = ["panel", "telegram", "agent"];

type StepId = "launching" | "waiting" | "server" | "checking" | "saving" | "releasing";
type Beat = Readonly<{ chapter: StageChapter; state: StageState; /** The seconds of the world's life this tick stands for. */ seconds: number; step?: StepId; players?: number }>;

const START_TICK_SECONDS = 25;
const STOP_TICK_SECONDS = 20;
const PLAY_TICK_SECONDS = 847;
const REST_TICK_SECONDS = 3 * 3600;

const asking: Beat = { chapter: "asks", state: "stopped", seconds: 5 };
const starting = (step: StepId): Beat => ({ chapter: "wakes", state: "starting", seconds: START_TICK_SECONDS, step });
const stopping = (step: StepId): Beat => ({ chapter: "leaves", state: "stopping", seconds: STOP_TICK_SECONDS, step });
const joining = (players: number): Beat => ({ chapter: "join", state: "running", seconds: PLAY_TICK_SECONDS, players });
const leaving = (players: number): Beat => ({ chapter: "leaves", state: "running", seconds: PLAY_TICK_SECONDS, players });
const resting: Beat = { chapter: "sleeps", state: "stopped", seconds: REST_TICK_SECONDS };

/** The loop, one beat a tick: asked, starting, running while friends come, then go, stopping once nobody is left, then rest. */
export const STAGE_BEATS: readonly Beat[] = [
  asking, asking,
  starting("launching"), starting("launching"), starting("waiting"), starting("server"), starting("server"),
  joining(0), joining(1), joining(2), joining(3), joining(4), joining(4),
  leaving(2), leaving(1), leaving(0),
  stopping("checking"), stopping("saving"), stopping("releasing"),
  resting, resting, resting, resting,
];

export const STAGE_TICKS = STAGE_BEATS.length;
/** One tick on screen, in milliseconds. */
export const STAGE_TICK_MS = 1000;
/** The seconds of the world's life one whole loop stands for. */
const LOOP_SECONDS = STAGE_BEATS.reduce((sum, beat) => sum + beat.seconds, 0);

const firstTick = (match: (beat: Beat) => boolean) => STAGE_BEATS.findIndex(match);
const STARTING_TICK = firstTick((beat) => beat.state === "starting");
const RUNNING_TICK = firstTick((beat) => beat.state === "running");
const STOPPING_TICK = firstTick((beat) => beat.state === "stopping");
const REST_TICK = firstTick((beat) => beat.chapter === "sleeps");

/** The tick a chapter begins at. */
export function chapterTick(chapter: StageChapter): number {
  return firstTick((beat) => beat.chapter === chapter);
}

/** The tick that shows a chapter while the stage stands still: asked, the start under way, every friend online, the save, the rest. */
export const STAGE_STILL: Readonly<Record<StageChapter, number>> = {
  asks: 0,
  wakes: STARTING_TICK + 2,
  join: RUNNING_TICK + 4,
  leaves: STOPPING_TICK + 1,
  sleeps: REST_TICK,
};

const STEP_LABEL: Readonly<Record<StepId, () => string>> = {
  launching: () => t("landing.stepLaunchingHost"),
  waiting: () => t("landing.stepWaitingHost"),
  server: () => t("landing.stepStartingServer"),
  checking: () => t("landing.stepCheckingSession"),
  saving: () => t("landing.stepSaving"),
  releasing: () => t("landing.stepReleasingHost"),
};

const START_SECONDS = STAGE_BEATS.filter((beat) => beat.state === "starting").length * START_TICK_SECONDS;
const STOP_SECONDS = STAGE_BEATS.filter((beat) => beat.state === "stopping").length * STOP_TICK_SECONDS;

/** The world the stage plays: its names and what its session shows while it runs. */
export type StageWorld = Readonly<{ game: string; world: string; release: string; address: AddressFacts }>;

export type StageFrame = Readonly<{
  tick: number;
  chapter: StageChapter;
  /** How much of the chapter has played once this tick ends, 0 to 1. */
  chapterShare: number;
  state: StageState;
  /** The start is being asked for or carried out, through `way`. */
  asked: boolean;
  way: StageWay;
  status: StatusDescriptor;
  /** The host follows the session in its own words, so no state is said twice in a card. */
  host: StatusDescriptor;
  glance: WorldGlance;
  progress: OperationProgressModel | null;
  release: string;
  /** When the newest backup was kept: the stop that just ended, else the stop before this session. */
  backupAt: string;
}>;

/** The seconds of the world's life from the loop's start to the start of a tick. */
function secondsAt(tick: number): number {
  return STAGE_BEATS.slice(0, tick).reduce((sum, beat) => sum + beat.seconds, 0);
}

function hostOf(beat: Beat): StatusDescriptor {
  if (beat.state === "stopped") return { kind: "off", label: t("landing.hostShutDown") };
  if (beat.state === "starting" && beat.step !== "server") return { kind: "progress", label: t("landing.hostLaunching") };
  if (beat.step === "releasing") return { kind: "progress", label: t("landing.hostShuttingDown") };
  return hostStatus("running");
}

/**
 * One frame of the stage: every part read from the same beat and the same clock. `loop` counts the sessions played;
 * each way in asks in its turn unless a person asked through one.
 */
export function stageFrame(tick: number, world: StageWorld, options: Readonly<{ loop?: number; way?: StageWay; now?: number }> = {}): StageFrame {
  const { loop = 0, way = STAGE_WAYS[loop % STAGE_WAYS.length]!, now = Date.now() } = options;
  const at = ((tick % STAGE_TICKS) + STAGE_TICKS) % STAGE_TICKS;
  const beat = STAGE_BEATS[at]!;
  const seconds = secondsAt(at);
  const since = (from: number) => new Date(now - (seconds - secondsAt(from)) * 1000).toISOString();
  const ago = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const working = beat.state === "starting" || beat.state === "stopping";
  const progress: OperationProgressModel | null = working ? {
    id: `stage-${loop}-${beat.state}`,
    title: operationLabel(beat.state === "starting" ? "start" : "stop"),
    status: { kind: "progress", label: t("common.running") },
    running: true,
    startedAt: since(beat.state === "starting" ? STARTING_TICK : STOPPING_TICK),
    ranSeconds: null,
    expectation: { expectedSeconds: beat.state === "starting" ? START_SECONDS : STOP_SECONDS },
    known: true,
    nests: false,
    logged: false,
    step: beat.step ? STEP_LABEL[beat.step]() : null,
    child: null,
    failure: null,
    caught: null,
    log: [],
  } : null;
  return {
    tick: at,
    chapter: beat.chapter,
    chapterShare: (at - chapterTick(beat.chapter) + 1) / STAGE_BEATS.filter((item) => item.chapter === beat.chapter).length,
    state: beat.state,
    asked: beat.chapter === "asks" || beat.state === "starting",
    way,
    status: sessionStatus(beat.state),
    host: hostOf(beat),
    glance: {
      live: beat.state !== "stopped",
      players: beat.state === "running" ? beat.players ?? 0 : null,
      address: beat.state === "running" ? world.address : null,
      launchedAt: beat.state === "running" ? since(RUNNING_TICK) : null,
      busy: working,
      stopping: beat.state === "stopping",
    },
    progress,
    release: world.release,
    backupAt: at >= REST_TICK ? since(REST_TICK) : ago(seconds + LOOP_SECONDS - secondsAt(REST_TICK)),
  };
}

/** The facts under the session: the host in its own words, the release and the newest backup. */
export function stageDetails(frame: StageFrame): readonly Detail[] {
  return [
    { key: "host", label: t("home.host"), value: { type: "status", status: frame.host } },
    { key: "release", label: t("common.release"), value: { type: "release", active: frame.release, desired: null } },
    { label: t("world.latestBackup"), value: { type: "time", at: frame.backupAt } },
  ];
}

const prefersReducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Position = Readonly<{ tick: number; loop: number; way: StageWay | null }>;

export type DoorStage = Readonly<{
  frame: StageFrame;
  playing: boolean;
  /** Start or stop the loop; a person who asked for less motion finds it stopped. */
  toggle: Action;
  /** Show a chapter: from its first tick while the loop plays, as its still frame while it stands. */
  show: (chapter: StageChapter) => void;
  /** The session's verb, as the world's page offers it: Start while stopped, Stop while running, busy between. */
  session: Action;
  /** Ask for the start through one way in; nothing happens unless the world is stopped. */
  ask: (way: StageWay) => void;
}>;

/** The stage's clock and its controls: it plays by itself, and a person can take any step of it. */
/** `hold` names a chapter to stand on (the UI gate asks for one in the address); null plays. */
export function useDoorStage(world: StageWorld, hold: string | null = null): DoorStage {
  // A person who asked for less motion, and a visit that holds the stage (the UI gate), find it standing on one chapter.
  const [held] = useState(() => {
    const chapter = STAGE_CHAPTERS.find((item) => item === hold);
    return chapter ?? (prefersReducedMotion() ? "join" : null);
  });
  const [playing, setPlaying] = useState(held === null);
  const [position, setPosition] = useState<Position>(() => ({ tick: held === null ? 0 : STAGE_STILL[held], loop: 0, way: null }));
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setPosition((at) => (at.tick + 1 < STAGE_TICKS ? { ...at, tick: at.tick + 1 } : { tick: 0, loop: at.loop + 1, way: null })), STAGE_TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing]);
  // The frame is drawn anew each tick; between ticks its times stay as they were read.
  const frame = useMemo(() => stageFrame(position.tick, world, { loop: position.loop, way: position.way ?? undefined }), [position, world]);
  const show = useCallback((chapter: StageChapter) => setPosition((at) => ({ ...at, tick: playing ? chapterTick(chapter) : STAGE_STILL[chapter] })), [playing]);
  const ask = useCallback((way: StageWay) => setPosition((at) => (STAGE_BEATS[at.tick]!.state === "stopped" ? { tick: playing ? STARTING_TICK : STAGE_STILL.wakes, loop: at.tick < STARTING_TICK ? at.loop : at.loop + 1, way } : at)), [playing]);
  const stop = useCallback(() => setPosition((at) => (STAGE_BEATS[at.tick]!.state === "running" ? { ...at, tick: playing ? STOPPING_TICK : STAGE_STILL.leaves } : at)), [playing]);
  const session = useMemo(() => {
    const stops = frame.state === "running" || frame.state === "stopping";
    return action(stops ? "session.stop" : "session.start", stops ? t("common.stop") : t("common.start"), stops ? stop : () => ask("panel"), { busy: frame.state === "starting" || frame.state === "stopping" });
  }, [frame.state, ask, stop]);
  const toggle = useMemo(() => action("stage.toggle", playing ? t("landing.pause") : t("landing.play"), () => setPlaying((now) => !now), { icon: playing ? "pause" : "play_arrow" }), [playing]);
  return { frame, playing, toggle, show, session, ask };
}
