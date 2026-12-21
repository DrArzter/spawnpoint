// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { useEffect, useState, type CSSProperties } from "react";

import type { Life, LifeSpan } from "../../../core/life-line";
import { valueTip } from "../../../components/ui/Tooltip";
import { cx } from "../../../lib/cx";
import { formatBytes, formatStamp } from "../../../lib/format";
import { t } from "../../../i18n";
import { shortDateTime } from "./DetailList";
import type { Tint } from "./GameGlyph";

// A line draws in once for each world in a session, as a chart does (A5); after that it stands.
const seen = new Set<string>();

/** A day of the line, from its milliseconds: "20 Aug", with the year when it is not this one. */
const day = (time: number) => formatStamp(new Date(time).toISOString())?.date ?? "";

function spanTip(span: LifeSpan): string {
  return [
    t("backups.wipeNumber", { number: span.number }),
    `${day(span.from)} – ${span.current ? t("life.today") : day(span.to)}`,
    t("life.days", { count: span.days }),
    t("common.releaseActiveRelease", { activeRelease: span.release }),
  ].join(" · ");
}

/**
 * A world's life on one line that ends today: each wipe a bar as long as its days, in the game's tint (the current
 * wipe full, a closed one faint), with a stem on the bar for each backup taken in it, as tall as the backup is large, and a notch where a month turns.
 * A wipe's number and days stand over its bar; the first day and today under the line. `chosen` keeps one wipe
 * strong and quiets the rest (the Backups filter). It is a picture: `label` says it in words, a bar and a stem say
 * theirs in a tooltip, and nothing on it is a control. The tint is the game's identity, never a status. Nothing is
 * drawn for a world with no wipe.
 */
export function LifeLine({ id, life, label, tint, chosen = null }: Readonly<{ id: string; life: Life; label: string; tint: Tint | "neutral"; chosen?: string | null }>) {
  const [reveal] = useState(() => !seen.has(id));
  useEffect(() => { seen.add(id); }, [id]);
  if (life.spans.length === 0 || life.from === null) return null;
  return (
    <div aria-label={label} className={cx("c-life", `c-life-tint-${tint}`, reveal && "c-life-reveal")} data-layout="life" role="img">
      <ol aria-hidden="true" className="c-life-spans">
        {life.skipped > 0 && <li className="c-life-skip">+{life.skipped}</li>}
        {life.spans.map((span) => (
          <li className={cx("c-life-span", span.current && "c-life-current", chosen !== null && chosen !== span.id && "c-life-quiet")} data-wipe={span.number} key={span.id} style={{ flexGrow: span.days }}>
            <span className="c-life-name">
              <b>#{span.number}</b>
              <span>{span.current ? t("world.wipeDayShort", { day: span.days }) : t("life.days", { count: span.days })}</span>
            </span>
            <span className="c-life-marks">
              {span.marks.map((mark) => (
                <i key={mark.key} style={{ "--c-life-at": mark.at, "--c-life-weight": mark.weight } as CSSProperties} {...valueTip(`${shortDateTime(mark.storedAt) ?? mark.storedAt} · ${formatBytes(mark.sizeBytes)}`)} />
              ))}
            </span>
            <span className="c-life-bar" {...valueTip(spanTip(span))}>{span.months.map((at) => <i key={at} style={{ "--c-life-at": at } as CSSProperties} />)}</span>
          </li>
        ))}
      </ol>
      <div aria-hidden="true" className="c-life-axis"><span>{day(life.from)}</span><span>{t("life.today")}</span></div>
    </div>
  );
}
