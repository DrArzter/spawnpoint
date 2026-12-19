import { useRef, type CSSProperties, type ReactNode } from "react";

import { IconButton } from "../components/ui/Button";
import { action, type Action } from "../core/actions";
import { STAGE_CHAPTERS, STAGE_WAYS, type DoorStage as Stage, type StageChapter, type StageFrame, type StageWay } from "../core/door-stage";
import type { ShelfGame } from "../demo/data";
import { WAY_VERBS } from "../demo/landing";
import { Icon, type IconName } from "../icons";
import { cx } from "../lib/cx";
import { ActionButton } from "../skins/console/ui/ActionButton";
import { gameTint } from "../skins/console/ui/GameGlyph";
import { Status } from "../skins/console/ui/Status";
import { t } from "../i18n";

/*
 * The front door's own parts: one evening of a world on a rail, the hero's world, the three ways to ask, the shelf
 * of games and the drawn cells under it. The rail, the hero's world and the ways read the stage's one frame
 * (core/door-stage.ts), so they tell one story with the world's page; every word comes from the catalogue.
 */

type WorldLook = "asleep" | "waking" | "awake" | "built";

/**
 * The world of the evening: one block, dark while it sleeps, its top face lit as it wakes, all of it lit while it runs.
 * On the paper the same block, `built`, is a release or a backup: a thing made once and kept.
 */
function WorldBlock({ look, sign }: Readonly<{ look: WorldLook; sign?: "rays" | "moon" }>) {
  return (
    <svg aria-hidden="true" className={cx("landing-world", `landing-world-${look}`)} focusable="false" viewBox="0 0 64 72">
      {sign === "rays" && <path className="landing-world-sign" d="M32 4v9M14 10l5 7M50 10l-5 7" />}
      {sign === "moon" && <path className="landing-world-sign" d="M37 3a8 8 0 1 0 8 11 6.5 6.5 0 0 1-8-11Z" />}
      <path className="landing-world-top" d="M32 22 56 35 32 48 8 35Z" />
      <path className="landing-world-left" d="M8 35 32 48v22L8 57Z" />
      <path className="landing-world-right" d="M56 35 32 48v22l24-13Z" />
    </svg>
  );
}

/** The friends at the world: one square each in a game tint; a friend who has left is an outline. */
function Friends({ here, gone = 0, away = false }: Readonly<{ here: number; gone?: number; away?: boolean }>) {
  return (
    <span aria-hidden="true" className={cx("landing-friends", away && "landing-friends-away")}>
      {FRIEND_TINTS.slice(0, here + gone).map((tint, index) => <i className={cx("landing-friend", `landing-tint-${tint}`, index >= here && "landing-friend-gone")} key={tint} />)}
    </span>
  );
}

const WORLD_LOOK: Readonly<Record<StageFrame["state"], WorldLook>> = { stopped: "asleep", starting: "waking", running: "awake", stopping: "waking" };

/**
 * The hero's picture: the world of the stage, large, living the same evening as the rail under it. It is dark while
 * the world is stopped, its top lights as it starts, all of it is lit while it runs, and a square stands beside it
 * for each friend online.
 */
export function HeroWorld({ frame }: Readonly<{ frame: StageFrame }>) {
  const players = frame.glance.players ?? 0;
  const sign = frame.state === "starting" ? "rays" : frame.chapter === "sleeps" ? "moon" : undefined;
  return (
    <span aria-hidden="true" className="landing-hero-world">
      <WorldBlock look={WORLD_LOOK[frame.state]} sign={sign} />
      <Friends away={frame.state !== "running"} gone={FRIEND_TINTS.length - players} here={players} />
    </span>
  );
}

/** What the stage shows in the hero's place while the world is stopped: the world asleep, and what it costs then. */
export function StageRest() {
  return (
    <div className="landing-stage-rest">
      <WorldBlock look="asleep" sign="moon" />
      <span className="landing-beat-cost">{t("landing.costStorage")}</span>
    </div>
  );
}

type Beat = Readonly<{ id: StageChapter; name: string; lit: boolean; cost?: string; say?: boolean; world: ReactNode; friends?: ReactNode }>;

/**
 * One evening, in five beats on one rail: the rail is a dashed hairline while the server is off and a lit bar while it
 * runs, so the picture says what the group pays for. A row on a desktop, a column on a phone. Each beat is a control
 * that shows its part of the session on the stage; the beat the stage plays is marked, and one mark walks the rail
 * with the stage's clock. One control stops the loop.
 */
export function Evening({ stage }: Readonly<{ stage: Stage }>) {
  const { frame } = stage;
  const beats: readonly Beat[] = [
    { id: "asks", name: t("landing.beatAsks"), lit: false, cost: t("landing.costStorage"), say: true, world: <WorldBlock look="asleep" /> },
    { id: "wakes", name: t("landing.beatWakes"), lit: true, cost: t("landing.costServer"), world: <WorldBlock look="waking" sign="rays" /> },
    { id: "join", name: t("landing.beatJoin"), lit: true, world: <WorldBlock look="awake" />, friends: <Friends here={4} /> },
    { id: "leaves", name: t("landing.beatLeaves"), lit: true, world: <WorldBlock look="awake" />, friends: <Friends gone={3} here={1} /> },
    { id: "sleeps", name: t("landing.beatSleeps"), lit: false, cost: t("landing.costStorage"), world: <WorldBlock look="asleep" sign="moon" /> },
  ];
  // Where the hour stands on the rail, 0 to 1. When the loop begins again the mark is drawn anew, so it never walks back.
  const hour = (STAGE_CHAPTERS.indexOf(frame.chapter) + frame.chapterShare) / STAGE_CHAPTERS.length;
  const walk = useRef({ hour, lap: 0 });
  if (hour < walk.current.hour) walk.current.lap += 1;
  walk.current.hour = hour;
  return (
    <div className="landing-evening-box">
      <IconButton aria-pressed={!stage.playing} className="landing-evening-toggle" icon={stage.toggle.icon!} label={stage.toggle.label} onClick={stage.toggle.run} />
      <ol aria-label={t("landing.evening")} className="landing-evening" data-playing={stage.playing ? "" : undefined} style={{ "--landing-hour": hour } as CSSProperties}>
        {beats.map((beat) => (
          <li className="landing-beat-item" key={beat.id}>
            <button aria-current={frame.chapter === beat.id ? "step" : undefined} className={cx("landing-beat", beat.lit && "landing-beat-lit")} data-beat={beat.id} onClick={() => stage.show(beat.id)} type="button">
              <span aria-hidden="true" className="landing-beat-art">
                {beat.say === true && <span className="landing-say landing-say-night">{WAY_VERBS.telegram.start}</span>}
                <span className="landing-beat-ground">{beat.world}{beat.friends}</span>
              </span>
              <span aria-hidden="true" className="landing-beat-rail" />
              <span className="landing-beat-words">
                <strong className="landing-beat-name">{beat.name}</strong>
                {beat.cost !== undefined && <span className="landing-beat-cost">{beat.cost}</span>}
              </span>
            </button>
          </li>
        ))}
        <li aria-hidden="true" className="landing-hour" key={`hour-${walk.current.lap}`} />
      </ol>
    </div>
  );
}

/** A game on the shelf: its own mark at poster size in its tint, or its letter, over its name. */
function ShelfTile({ game }: Readonly<{ game: ShelfGame }>) {
  const { mark, tint } = game.presentation;
  return (
    <li className={cx("landing-game", `landing-tint-${gameTint(tint)}`)}>
      <span aria-hidden="true" className="landing-game-art">
        {mark
          ? <svg fill="currentColor" focusable="false" viewBox={mark.viewBox}><path d={mark.d} /></svg>
          : <span className="landing-game-letter">{game.code.slice(0, 1)}</span>}
      </span>
      <strong className="landing-game-name">{game.displayName}</strong>
    </li>
  );
}

/** The shelf: every game, then the open place a new game module takes. */
export function Shelf({ games, labelledBy }: Readonly<{ games: readonly ShelfGame[]; labelledBy: string }>) {
  return (
    <ul aria-labelledby={labelledBy} className="landing-shelf">
      {games.map((game) => <ShelfTile game={game} key={game.id} />)}
      <li className="landing-game landing-game-next landing-tint-neutral">
        <span aria-hidden="true" className="landing-game-art"><svg className="landing-slot" focusable="false" viewBox="0 0 64 72"><path d="M32 22 56 35 32 48 8 35ZM8 35v22l24 13 24-13V35M32 48v22" /><path d="M32 2v12M26 8h12" /></svg></span>
        <strong className="landing-game-name">{t("landing.gamesMore")}</strong>
      </li>
    </ul>
  );
}

/** One of a section's three cells: what it is, and under it its thing, drawn. */
type Cell = Readonly<{ id: string; icon: IconName; name: string; art: ReactNode }>;

function Trio({ cells, labelledBy, ordered = false, kind }: Readonly<{ cells: readonly Cell[]; labelledBy: string; ordered?: boolean; kind: string }>) {
  const List = ordered ? "ol" : "ul";
  return (
    <List aria-labelledby={labelledBy} className={cx("landing-trio", `landing-trio-${kind}`)}>
      {cells.map((cell) => (
        <li className="landing-cell" data-cell={cell.id} key={cell.id}>
          <span className="landing-cell-name"><Icon name={cell.icon} size={20} /><span>{cell.name}</span></span>
          <span aria-hidden="true" className="landing-cell-art">{cell.art}</span>
        </li>
      ))}
    </List>
  );
}

/** Small squares in a row: the parts of a preset, the players who hold a pack, the people of a group. */
function Squares({ tints, look }: Readonly<{ tints: readonly string[]; look?: (index: number) => string | false }>) {
  return <span className="landing-squares">{tints.map((tint, index) => <i className={cx("landing-friend", `landing-tint-${tint}`, look?.(index))} key={`${tint}-${index}`} />)}</span>;
}

const FRIEND_TINTS = ["teal", "amber", "rose", "sky"] as const;

const WAY_LOOK: Readonly<Record<StageWay, Readonly<{ icon: IconName; name: () => string }>>> = {
  panel: { icon: "public", name: () => t("landing.wayPanel") },
  telegram: { icon: "send", name: () => t("landing.wayTelegram") },
  agent: { icon: "hub", name: () => t("landing.wayAgent") },
};

/** What one way in offers now: the panel its button, the bot its start command, an agent its start and stop tools. */
function wayAction(way: StageWay, stage: Stage): Action {
  const { session, frame } = stage;
  if (way === "panel") return { ...session, id: "way.panel" };
  if (way === "agent") {
    const stops = frame.state === "running" || frame.state === "stopping";
    return { ...session, id: "way.agent", label: stops ? WAY_VERBS.agent.stop ?? WAY_VERBS.agent.start : WAY_VERBS.agent.start, run: stops ? session.run : () => stage.ask("agent") };
  }
  // The bot has no stop command, so its control is refused while the world is up.
  return action("way.telegram", WAY_VERBS.telegram.start, () => stage.ask("telegram"), frame.state === "stopped" ? {} : { disabled: true, hint: t("landing.wayRefused") });
}

/**
 * The three ways to ask for a world, each with its verb as a control of the stage and the world's state as that way
 * reads it: one world, the same state everywhere. The way that asked for this session is marked.
 */
export function Ways({ stage, labelledBy }: Readonly<{ stage: Stage; labelledBy: string }>) {
  return (
    <ul aria-labelledby={labelledBy} className="landing-trio landing-trio-ways">
      {STAGE_WAYS.map((way) => (
        <li className={cx("landing-cell", stage.frame.asked && stage.frame.way === way && "landing-cell-asking")} data-cell={way} key={way}>
          <span className="landing-cell-name"><Icon name={WAY_LOOK[way].icon} size={20} /><span>{WAY_LOOK[way].name()}</span></span>
          <span className="landing-cell-art landing-way-row">
            <ActionButton action={wayAction(way, stage)} className={way === "panel" ? undefined : "c-mono"} size="sm" variant={way === "panel" && stage.session.id === "session.start" ? "primary" : "default"} />
            <Status status={stage.frame.status} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A preset's parts become one release, and every player holds the same pack of it: three steps in order. */
export function BuildChain({ labelledBy }: Readonly<{ labelledBy: string }>) {
  return (
    <Trio
      cells={[
        { id: "preset", icon: "tune", name: t("common.preset"), art: <Squares look={() => "landing-friend-gone"} tints={["neutral", "neutral", "neutral", "neutral", "neutral"]} /> },
        { id: "release", icon: "deployed_code", name: t("common.release"), art: <WorldBlock look="built" /> },
        { id: "pack", icon: "download", name: t("releases.clientPack"), art: <span className="landing-packs">{FRIEND_TINTS.map((tint) => <span className="landing-pack" key={tint}><WorldBlock look="built" /><i className={cx("landing-friend", `landing-tint-${tint}`)} /></span>)}</span> },
      ]}
      kind="build"
      labelledBy={labelledBy}
      ordered
    />
  );
}

/** What the group decides for itself, one line each, with its thing drawn under it. */
export function Rules({ labelledBy }: Readonly<{ labelledBy: string }>) {
  return (
    <Trio
      cells={[
        { id: "roles", icon: "admin_panel_settings", name: t("landing.ruleRoles"), art: <Squares look={(index) => index === 0 && "landing-friend-lead"} tints={FRIEND_TINTS} /> },
        { id: "invite", icon: "person_add", name: t("landing.ruleInvite"), art: <Squares look={(index) => index === 3 && "landing-friend-gone"} tints={FRIEND_TINTS} /> },
        { id: "backup", icon: "backup", name: t("landing.ruleBackup"), art: <span className="landing-backups"><WorldBlock look="asleep" /><WorldBlock look="built" /><WorldBlock look="built" /><WorldBlock look="built" /></span> },
      ]}
      kind="rules"
      labelledBy={labelledBy}
    />
  );
}
