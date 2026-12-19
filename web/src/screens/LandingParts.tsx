import type { ReactNode } from "react";

import type { ShelfGame } from "../demo/data";
import { Icon, type IconName } from "../icons";
import { cx } from "../lib/cx";
import { gameTint } from "../skins/console/ui/GameGlyph";
import { t } from "../i18n";

/*
 * The front door's own drawings: one evening of a world, the shelf of games, the three ways to ask. They are pictures,
 * not console parts, so nothing in them is a control; every word beside them comes from the catalogue.
 */

/** What a person sends to start a world: the bot's command and the agent's tool, as the code names them. */
const BOT_COMMAND = "/server_start";
const AGENT_TOOL = "start_world";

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
function Friends({ here, gone = 0 }: Readonly<{ here: number; gone?: number }>) {
  const tints = FRIEND_TINTS;
  return (
    <span aria-hidden="true" className="landing-friends">
      {tints.slice(0, here + gone).map((tint, index) => <i className={cx("landing-friend", `landing-tint-${tint}`, index >= here && "landing-friend-gone")} key={tint} />)}
    </span>
  );
}

/** The hero's picture: the world awake, large, with the friends beside it. Shown where the row has room for it. */
export function HeroWorld() {
  return <span aria-hidden="true" className="landing-hero-world"><WorldBlock look="awake" sign="rays" /><Friends here={4} /></span>;
}

type Beat = Readonly<{ id: string; name: string; lit: boolean; cost?: string; say?: boolean; world: ReactNode; friends?: ReactNode }>;

/**
 * One evening, in five beats on one rail: the rail is a dashed hairline while the server is off and a lit bar while it
 * runs, so the picture says what the group pays for. A row on a desktop, a column on a phone.
 */
export function Evening() {
  const beats: readonly Beat[] = [
    { id: "asks", name: t("landing.beatAsks"), lit: false, cost: t("landing.costStorage"), say: true, world: <WorldBlock look="asleep" /> },
    { id: "wakes", name: t("landing.beatWakes"), lit: true, cost: t("landing.costServer"), world: <WorldBlock look="waking" sign="rays" /> },
    { id: "join", name: t("landing.beatJoin"), lit: true, world: <WorldBlock look="awake" />, friends: <Friends here={4} /> },
    { id: "leaves", name: t("landing.beatLeaves"), lit: true, world: <WorldBlock look="awake" />, friends: <Friends gone={3} here={1} /> },
    { id: "sleeps", name: t("landing.beatSleeps"), lit: false, cost: t("landing.costStorage"), world: <WorldBlock look="asleep" sign="moon" /> },
  ];
  return (
    <ol aria-label={t("landing.evening")} className="landing-evening">
      {beats.map((beat) => (
        <li className={cx("landing-beat", beat.lit && "landing-beat-lit")} data-beat={beat.id} key={beat.id}>
          <span className="landing-beat-art">
            {beat.say === true && <span aria-hidden="true" className="landing-say landing-say-night">{BOT_COMMAND}</span>}
            <span className="landing-beat-ground">{beat.world}{beat.friends}</span>
          </span>
          <span aria-hidden="true" className="landing-beat-rail" />
          <span className="landing-beat-words">
            <strong className="landing-beat-name">{beat.name}</strong>
            {beat.cost !== undefined && <span className="landing-beat-cost">{beat.cost}</span>}
          </span>
        </li>
      ))}
    </ol>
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
          <span aria-hidden={cell.id === "panel" ? undefined : true} className="landing-cell-art">{cell.art}</span>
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

/** The three ways to ask for a world, each with what a person presses or sends there. */
export function Ways({ labelledBy }: Readonly<{ labelledBy: string }>) {
  return (
    <Trio
      cells={[
        { id: "panel", icon: "public", name: t("landing.wayPanel"), art: <span className="landing-say landing-say-press"><Icon name="play_arrow" size={16} />{t("common.start")}</span> },
        { id: "telegram", icon: "send", name: t("landing.wayTelegram"), art: <span className="landing-say">{BOT_COMMAND}</span> },
        { id: "agent", icon: "hub", name: t("landing.wayAgent"), art: <span className="landing-say">{AGENT_TOOL}</span> },
      ]}
      kind="ways"
      labelledBy={labelledBy}
    />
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
