import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { OperationProgressModel, WorldGlance } from "../../../core/models";
import type { GamePresentation } from "../../../model";
import { cx } from "../../../lib/cx";
import { reducedMotion } from "../ui/motion";
import { progressShare, useSecondClock } from "../../../core/operation-progress";
import { Address } from "../ui/Address";
import { Card } from "../ui/Card";
import { gameTint } from "../ui/GameGlyph";
import { useNow } from "../ui/Flashbar";
import { RESTED, Tick } from "../ui/Tick";
import { dayNumber, formatUptime } from "../../../lib/format";
import { clock, elapsedSeconds, eta } from "../../../lib/operation-time";
import { t } from "../../../i18n";

/**
 * The two moments of a session that the hero marks once (A30), neither on the first view of a page: `entered`, the
 * session's facts came while the page was open (a start was asked); `landed`, the start ended and the world runs. A new start
 * clears `landed`, so the next one plays again. Neither under reduced motion.
 */
function useMoments(live: boolean, starting: boolean): Readonly<{ entered: boolean; landed: boolean }> {
  const before = useRef({ live, starting });
  const [moments, setMoments] = useState({ entered: false, landed: false });
  useEffect(() => {
    const was = before.current;
    before.current = { live, starting };
    if (reducedMotion()) return;
    if (!was.live && live) setMoments((now) => ({ ...now, entered: true }));
    if (was.starting && !starting && live) setMoments((now) => ({ ...now, landed: true }));
    else if (starting || !live) setMoments((now) => (now.landed ? { ...now, landed: false } : now));
  }, [live, starting]);
  return moments;
}

/**
 * The world's banner. It always stands: its game's mark, large and faint at the end edge, and the world's day, counted
 * from the start of its current wipe; the address, or the words that stand for it. While a session lives it also holds
 * the uptime and the players, from the first step of a start to the end of a stop. The header pill is the one state
 * mark (R3). The 3px top rule is the game's tint (never a status; a tint the skin does not know is the neutral one): a
 * faint track while the world is off, full while it runs. While a start runs the rule fills towards the expected time
 * and the uptime's place shows the step; a stop drains it. `label` says the work to a screen reader.
 */
export function Hero({ glance, label, game, progress = null }: Readonly<{ glance: WorldGlance; label: string; game: Readonly<{ code: string; presentation: GamePresentation }>; progress?: OperationProgressModel | null }>) {
  const working = progress?.running === true ? progress : null;
  const now = useNow(glance.live && glance.launchedAt !== null);
  const second = useSecondClock(working !== null);
  const { entered, landed } = useMoments(glance.live, working !== null && glance.stopping !== true);
  const share = working === null ? null : progressShare(working, second);
  let fill: number | undefined = 0;
  if (glance.live) fill = share === null ? undefined : glance.stopping ? 1 - share : share;
  const { mark, tint } = game.presentation;
  const day = glance.life ? dayNumber(glance.life.since, now) : null;
  return (
    <Card body="bare" className={cx("c-hero", `c-hero-tint-${gameTint(tint)}`, glance.live && "c-hero-live")} label={t("world.sessionGlance")}>
      <span aria-hidden="true" className="c-hero-rule" style={fill === undefined ? undefined : ({ "--c-hero-fill": fill } as CSSProperties)}>
        {landed && <span className="c-hero-glint" />}
      </span>
      {/* The game's own mark as the banner's picture: decoration laid under the facts on purpose. */}
      {mark && <span aria-hidden="true" className="c-hero-mark" data-layer="glyph"><svg fill="currentColor" viewBox={mark.viewBox}><path d={mark.d} /></svg></span>}
      {glance.busy && <span className="c-sr" role="status">{label}</span>}
      <dl className="c-hero-facts">
        <div className="c-hero-fact c-hero-id">
          <dt>{glance.life && day !== null ? t("world.wipeDay", { number: glance.life.number }) : t("common.wipe")}</dt>
          <dd className={day === null ? undefined : "c-hero-big"}>
            {day === null ? <span className="c-faint">{t("world.noWipesYet")}</span> : <Tick value={day} />}
          </dd>
        </div>
        {glance.live && (working === null ? (
          <div className={cx("c-hero-fact", entered && "c-hero-entered", landed && "c-hero-landed")}>
            <dt>{t("common.uptime")}</dt>
            <dd className="c-hero-big">{formatUptime(glance.launchedAt, now) ?? <span className="c-faint">—</span>}</dd>
          </div>
        ) : (
          <div className={cx("c-hero-fact", entered && "c-hero-entered")}>
            <dt>{t("operation.step")}</dt>
            <dd className="c-hero-step">
              <span>{working.step ?? working.title}</span>
              <span className="c-mono c-faint">{[clock(elapsedSeconds(working.startedAt, second) ?? 0), eta(working.startedAt, working.expectation, second)?.text].filter(Boolean).join(" · ")}</span>
            </dd>
          </div>
        ))}
        {glance.live && (
          <div className={cx("c-hero-fact", entered && "c-hero-entered")}>
            <dt>{t("world.playersOnline")}</dt>
            <dd className="c-hero-big">{glance.players === null ? <span className="c-faint">—</span> : <Tick value={glance.players} />}</dd>
          </div>
        )}
        <div className={cx("c-hero-fact c-hero-address", landed && RESTED)}>
          <dt>{t("common.address")}</dt>
          <dd>{glance.address ? <Address address={glance.address} copy /> : <span className="c-faint">{glance.addressAbsent ?? "—"}</span>}</dd>
        </div>
      </dl>
    </Card>
  );
}
