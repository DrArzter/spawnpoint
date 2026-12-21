// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import type { ReactNode } from "react";

import { cx } from "../../../lib/cx";
import { Card } from "./Card";
import { tintClass, type GlyphGame } from "./GameGlyph";

/**
 * A game's banner: a top rule in the game's tint, a wash of it that rises towards the end edge and the game's own
 * mark there, large and faint. The mark is a picture laid under the content on purpose, never a control or a status.
 * `figure` is the one large number at the start edge, under its label; the rest stands beside it. The rule is a
 * faint track while nothing of the game runs and full while something does (`live`); the tint is identity, so a
 * state still has its own mark and word.
 */
export function Banner({ game, label, figure, live = false, children }: Readonly<{
  game: GlyphGame;
  /** Names the banner, which has no title of its own. */
  label: string;
  figure: Readonly<{ label: string; value: ReactNode }>;
  live?: boolean;
  children: ReactNode;
}>) {
  const { mark, tint } = game.presentation;
  return (
    <Card body="bare" className={cx("c-banner", tintClass(tint), live && "c-banner-live")} label={label}>
      <span aria-hidden="true" className="c-banner-rule" />
      {mark && <span aria-hidden="true" className="c-banner-mark" data-layer="glyph"><svg fill="currentColor" viewBox={mark.viewBox}><path d={mark.d} /></svg></span>}
      <div className="c-banner-body">
        <dl className="c-banner-figure">
          <dt>{figure.label}</dt>
          <dd>{figure.value}</dd>
        </dl>
        <div className="c-banner-rest">{children}</div>
      </div>
    </Card>
  );
}
