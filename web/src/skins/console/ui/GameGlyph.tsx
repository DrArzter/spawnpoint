import type { ReactNode } from "react";

import { Icon, type IconName } from "../../../icons";
import type { GamePresentation } from "../../../model";
import { cx } from "../../../lib/cx";
import { noteTip, valueTip } from "../../../components/ui/Tooltip";

/*
 * A game's own tint and mark, never a logo and never a status. The game's
 * module draws its mark (a game-icons.net symbol, CC BY 3.0, recoloured with
 * currentColor), so platform code names no game. The name always stands
 * beside it, so the mark is hidden from assistive technology. A game with no
 * mark shows the first letter of its code; a tint the skin does not know is
 * the neutral one.
 */

/** The game tints the console knows, by name. */
export const TINTS = ["teal", "amber", "rose", "sky", "leaf"] as const;
export type Tint = (typeof TINTS)[number];

const tints: ReadonlySet<string> = new Set(TINTS);

/** A game's tint by name: one the console knows, else the neutral one. Identity, never a status. */
export function gameTint(tint: string | null): Tint | "neutral" {
  return tint !== null && tints.has(tint) ? tint as Tint : "neutral";
}

/**
 * The classes that hand a game's tint to what stands inside (`--c-tint`): a banner's rule and mark, a surface's top
 * rule, the page ground. A tint the console does not know is the neutral one.
 */
export function tintClass(tint: string | null): string {
  const known = gameTint(tint);
  return known === "neutral" ? "c-tinted" : `c-tinted c-tinted-${known}`;
}

export type GlyphGame = Readonly<{ code: string; presentation: GamePresentation }>;

export function GameGlyph({ game, size = "md", className }: Readonly<{ game: GlyphGame; size?: "sm" | "md" | "lg"; className?: string }>) {
  const { mark, tint } = game.presentation;
  return (
    <span aria-hidden="true" className={cx("c-glyph", `c-glyph-${size}`, tint !== null && tints.has(tint) && `c-glyph-tint-${tint}`, className)}>
      {mark
        ? <svg fill="currentColor" viewBox={mark.viewBox}><path d={mark.d} /></svg>
        : <span className="c-glyph-letter">{game.code.slice(0, 1)}</span>}
    </span>
  );
}

/** A game's mark and its name on one text line, as in the top bar; a link to the game's home when `href` is given. */
export function GameName({ game, href }: Readonly<{ game: GlyphGame & Readonly<{ displayName: string }>; href?: string }>) {
  const content = <><GameGlyph game={game} size="sm" /><span className="c-game-name-text">{game.displayName}</span></>;
  return href ? <a className="c-game-name" href={href}>{content}</a> : <span className="c-game-name">{content}</span>;
}

/**
 * A world, or another record of one game such as a preset, in a list across games (owner rule): its game's mark
 * before its name on one line, the game's name not written but said by the mark's tooltip and spoken text. It is the
 * row's one leading mark; the row says its state in words, by tone, never by a second mark. A row about no game (the
 * access requests) takes its own icon in the same box, so every name in the column starts on one edge.
 */
export function WorldName(props: Readonly<{ name: ReactNode; tip?: string } & ({ game: GlyphGame & Readonly<{ displayName: string }> } | { icon: IconName; label: string })>) {
  const label = "game" in props ? props.game.displayName : props.label;
  // The name stays on one line, cut with an ellipsis; its full text shows only while it is cut. A caller's `tip` is
  // the whole of what the name shortens (a notification's text), and shows always.
  const cut = props.tip === undefined && typeof props.name === "string" ? props.name : undefined;
  return (
    <span className="c-game-name c-world-name">
      <span aria-label={label} className="c-world-name-mark" role="img" {...noteTip(label, true)}>
        {"game" in props
          ? <GameGlyph game={props.game} size="sm" />
          : <span aria-hidden="true" className="c-glyph c-glyph-sm"><Icon name={props.icon} size={16} /></span>}
      </span>
      <span className="c-game-name-text" data-cut={cut} {...valueTip(props.tip)}>{props.name}</span>
    </span>
  );
}
