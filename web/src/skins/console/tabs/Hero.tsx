import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { OperationProgressModel, WorldGlance } from "../../../core/models";
import { cx } from "../../../lib/cx";
import { reducedMotion } from "../ui/motion";
import { progressShare, useSecondClock } from "../../../core/operation-progress";
import { Address } from "../ui/Address";
import { Card } from "../ui/Card";
import { gameTint } from "../ui/GameGlyph";
import { useNow } from "../ui/Flashbar";
import { RESTED, Tick } from "../ui/Tick";
import { formatUptime } from "../../../lib/format";
import { clock, elapsedSeconds, eta } from "../../../lib/operation-time";
import { t } from "../../../i18n";

/**
 * The two moments of a session that the hero marks once (A30), neither on the first view of a page: `entered`, the
 * hero came while the page was open (a start was asked); `landed`, the start ended and the world runs. A new start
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
 * The live session in three facts: uptime, players and the address. It stands from the first step of a start to the
 * end of a stop; a world with no session has no hero, and its state is the header pill (R3). The hero's 3px top rule is the world's game tint (never a status); a tint it does not know is the neutral one.
 * While a start runs the rule fills towards the expected time and the uptime's place shows the step; a stop drains
 * it. `label` says the work to a screen reader.
 */
export function Hero({ glance, label, tint, progress = null }: Readonly<{ glance: WorldGlance; label: string; tint: string | null; progress?: OperationProgressModel | null }>) {
  const working = progress?.running === true ? progress : null;
  const now = useNow(glance.launchedAt !== null);
  const second = useSecondClock(working !== null);
  const { entered, landed } = useMoments(glance.live, working !== null && glance.stopping !== true);
  if (!glance.live) return null;
  const share = working === null ? null : progressShare(working, second);
  const fill = share === null ? undefined : glance.stopping ? 1 - share : share;
  return (
    <Card body="bare" className={cx("c-hero", `c-hero-tint-${gameTint(tint)}`, entered && "c-hero-entered")} label={t("world.sessionGlance")}>
      <span aria-hidden="true" className="c-hero-rule" style={fill === undefined ? undefined : ({ "--c-hero-fill": fill } as CSSProperties)}>
        {landed && <span className="c-hero-glint" />}
      </span>
      {glance.busy && <span className="c-sr" role="status">{label}</span>}
      <dl className="c-hero-facts">
        {working === null ? (
          <div className={cx("c-hero-fact", landed && "c-hero-landed")}>
            <dt>{t("common.uptime")}</dt>
            <dd className="c-hero-big">{formatUptime(glance.launchedAt, now) ?? <span className="c-faint">—</span>}</dd>
          </div>
        ) : (
          <div className="c-hero-fact">
            <dt>{t("operation.step")}</dt>
            <dd className="c-hero-step">
              <span>{working.step ?? working.title}</span>
              <span className="c-mono c-faint">{[clock(elapsedSeconds(working.startedAt, second) ?? 0), eta(working.startedAt, working.expectation, second)?.text].filter(Boolean).join(" · ")}</span>
            </dd>
          </div>
        )}
        <div className="c-hero-fact">
          <dt>{t("world.playersOnline")}</dt>
          <dd className="c-hero-big">{glance.players === null ? <span className="c-faint">—</span> : <Tick value={glance.players} />}</dd>
        </div>
        <div className={cx("c-hero-fact c-hero-address", landed && RESTED)}>
          <dt>{t("common.address")}</dt>
          <dd>{glance.address ? <Address address={glance.address} copy /> : <span className="c-faint">—</span>}</dd>
        </div>
      </dl>
    </Card>
  );
}
