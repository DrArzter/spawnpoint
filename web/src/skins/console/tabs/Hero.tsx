import type { WorldGlance } from "../../../core/models";
import { Address } from "../ui/Address";
import { Card } from "../ui/Card";
import { gameTint } from "../ui/GameGlyph";
import { useNow } from "../ui/Flashbar";
import { ProgressBar } from "../ui/ProgressBar";
import { Tick } from "../ui/Tick";
import { formatUptime } from "../../../lib/format";
import { t } from "../../../i18n";

/**
 * The live session in three facts: uptime, players and the address. A world
 * with no live session has no hero; its state is the header pill (R3).
 */
/** The hero's 3px top rule is the world's game tint (never a status); a tint it does not know is the neutral one. */
export function Hero({ glance, label, tint }: Readonly<{ glance: WorldGlance; label: string; tint: string | null }>) {
  const now = useNow(glance.launchedAt !== null);
  if (!glance.live) return null;
  return (
    <Card body="bare" className={`c-hero c-hero-tint-${gameTint(tint)}`} label={t("world.sessionGlance")}>
      {glance.busy && <ProgressBar className="c-hero-busy" label={label} />}
      <dl className="c-hero-facts">
        <div className="c-hero-fact">
          <dt>{t("common.uptime")}</dt>
          <dd className="c-hero-big">{formatUptime(glance.launchedAt, now) ?? <span className="c-faint">—</span>}</dd>
        </div>
        <div className="c-hero-fact">
          <dt>{t("world.playersOnline")}</dt>
          <dd className="c-hero-big">{glance.players === null ? <span className="c-faint">—</span> : <Tick value={glance.players} />}</dd>
        </div>
        <div className="c-hero-fact c-hero-address">
          <dt>{t("common.address")}</dt>
          <dd>{glance.address ? <Address address={glance.address} copy /> : <span className="c-faint">—</span>}</dd>
        </div>
      </dl>
    </Card>
  );
}
