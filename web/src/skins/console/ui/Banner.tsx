// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import type { ReactNode } from "react";

import { cx } from "../../../lib/cx";
import { Card } from "./Card";
import { tintClass, type GlyphGame } from "./GameGlyph";

/** One figure of a banner: a label over one large value. With `href` the whole cell opens it. */
export type BannerFigure = Readonly<{ id: string; label: ReactNode; value: ReactNode; href?: string; onClick?: () => void }>;

/**
 * A game's banner: a top rule in the game's tint, a wash of it that rises towards the end edge and the game's own
 * mark there, large and faint. The mark is a picture laid under the content on purpose, never a control or a status.
 * The figures stand in one row of equal cells, each a label over one large value, as the world's banner reads; `foot`
 * runs under them across the cells (a bar of their parts). The rule is a faint track while nothing of the game runs
 * and full while something does (`live`); the tint is identity, so a state still has its own mark and word.
 */
export function Banner({ game, label, figures, foot, live = false }: Readonly<{
  game: GlyphGame;
  /** Names the banner, which has no title of its own. */
  label: string;
  figures: readonly BannerFigure[];
  foot?: ReactNode;
  live?: boolean;
}>) {
  const { mark, tint } = game.presentation;
  return (
    <Card body="bare" className={cx("c-banner", tintClass(tint), live && "c-banner-live")} label={label}>
      <span aria-hidden="true" className="c-banner-rule" />
      {mark && <span aria-hidden="true" className="c-banner-mark" data-layer="glyph"><svg fill="currentColor" viewBox={mark.viewBox}><path d={mark.d} /></svg></span>}
      <div className="c-banner-body">
        <dl className="c-banner-figures">
          {figures.map((figure) => (
            <div className={cx("c-banner-figure", figure.href !== undefined && "c-banner-link")} key={figure.id}>
              <dt>{figure.href === undefined ? figure.label : <a href={figure.href} onClick={figure.onClick}>{figure.label}</a>}</dt>
              <dd>{figure.value}</dd>
            </div>
          ))}
        </dl>
        {foot && <div className="c-banner-foot">{foot}</div>}
      </div>
    </Card>
  );
}
