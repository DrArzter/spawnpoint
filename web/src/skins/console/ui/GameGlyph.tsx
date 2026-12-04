import type { GamePresentation } from "../../../model";
import { cx } from "../../../lib/cx";

/*
 * A game's own tint and mark, never a logo and never a status. The game's
 * module draws its mark (a game-icons.net symbol, CC BY 3.0, recoloured with
 * currentColor), so platform code names no game. The name always stands
 * beside it, so the mark is hidden from assistive technology. A game with no
 * mark shows the first letter of its code; a tint the skin does not know is
 * the neutral one.
 */

const tints: ReadonlySet<string> = new Set(["teal", "amber", "rose"]);

/** A game's tint by name: one the console knows, else the neutral one. Identity, never a status. */
export function gameTint(tint: string | null): "teal" | "amber" | "rose" | "neutral" {
  return tint !== null && tints.has(tint) ? tint as "teal" | "amber" | "rose" : "neutral";
}

type GlyphGame = Readonly<{ code: string; presentation: GamePresentation }>;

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
