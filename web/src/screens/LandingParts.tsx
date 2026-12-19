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

type WorldLook = "asleep" | "waking" | "awake";

/** The world of the evening: one block, dark while it sleeps, its top face lit as it wakes, all of it lit while it runs. */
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
  const tints = ["teal", "amber", "rose", "neutral"] as const;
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
      <span className="landing-game-words">
        <strong className="landing-game-name">{game.displayName}</strong>
        <span aria-hidden="true" className="landing-game-code">{game.code}</span>
      </span>
    </li>
  );
}

export function Shelf({ games, labelledBy }: Readonly<{ games: readonly ShelfGame[]; labelledBy: string }>) {
  return <ul aria-labelledby={labelledBy} className="landing-shelf">{games.map((game) => <ShelfTile game={game} key={game.id} />)}</ul>;
}

/** The three ways to ask for a world, each with what a person presses or sends there. */
export function Ways({ labelledBy }: Readonly<{ labelledBy: string }>) {
  const ways: readonly Readonly<{ id: string; icon: IconName; name: string; say: ReactNode }>[] = [
    { id: "panel", icon: "public", name: t("landing.wayPanel"), say: <><Icon name="play_arrow" size={16} />{t("common.start")}</> },
    { id: "telegram", icon: "send", name: t("landing.wayTelegram"), say: BOT_COMMAND },
    { id: "agent", icon: "hub", name: t("landing.wayAgent"), say: AGENT_TOOL },
  ];
  return (
    <ul aria-labelledby={labelledBy} className="landing-ways">
      {ways.map((way) => (
        <li className="landing-way" data-way={way.id} key={way.id}>
          <span className="landing-way-name"><Icon name={way.icon} size={20} />{way.name}</span>
          <span className={cx("landing-say", way.id === "panel" && "landing-say-press")}>{way.say}</span>
        </li>
      ))}
    </ul>
  );
}

/** A preset becomes a release, and the release gives every player its client pack: three steps on one line. */
export function BuildChain({ labelledBy }: Readonly<{ labelledBy: string }>) {
  const steps: readonly Readonly<{ id: string; icon: IconName; name: string }>[] = [
    { id: "preset", icon: "tune", name: t("common.preset") },
    { id: "release", icon: "deployed_code", name: t("common.release") },
    { id: "pack", icon: "download", name: t("releases.clientPack") },
  ];
  return (
    <ol aria-labelledby={labelledBy} className="landing-chain">
      {steps.map((step, index) => (
        <li className="landing-step" data-step={step.id} key={step.id}>
          {index > 0 && <Icon className="landing-step-arrow" name="chevron_right" size={16} />}
          <span aria-hidden="true" className="landing-step-mark"><Icon name={step.icon} size={20} /></span>
          <strong className="landing-step-name">{step.name}</strong>
        </li>
      ))}
    </ol>
  );
}

/** What the group decides for itself, one line each. */
export function Rules({ labelledBy }: Readonly<{ labelledBy: string }>) {
  const rules: readonly Readonly<{ id: string; icon: IconName; line: string }>[] = [
    { id: "roles", icon: "admin_panel_settings", line: t("landing.ruleRoles") },
    { id: "invite", icon: "person_add", line: t("landing.ruleInvite") },
    { id: "backup", icon: "backup", line: t("landing.ruleBackup") },
  ];
  return (
    <ul aria-labelledby={labelledBy} className="landing-rules">
      {rules.map((rule) => <li className="landing-rule" key={rule.id}><Icon name={rule.icon} size={20} /><span>{rule.line}</span></li>)}
    </ul>
  );
}
