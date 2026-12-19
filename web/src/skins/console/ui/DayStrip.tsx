import type { StatusKind } from "../../../core/status";
import { valueTip } from "../../../components/ui/Tooltip";
import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";
import { StatusMark, statusTone } from "./Status";
import type { Tint } from "./GameGlyph";

/** One thing that happened in a day: whose it is by tint (a game's, else neutral) and, when it warns, its state's mark. */
export type DayMark = Readonly<{ id: string; tint: Tint | "neutral"; kind: StatusKind; tip: string }>;

export type Day = Readonly<{ id: string; name: string; label: string; today: boolean; marks: readonly DayMark[] }>;

/** The most marks a day draws; the rest are one count above them, so the strip keeps one height. */
export const DAY_CAP = 4;

/**
 * Days on one baseline, the last one today: each day a stack of bars, one for each thing that happened, in its
 * owner's tint; a warning or an error wears its state's mark and tone instead, so colour is never the only sign.
 * A day's name stands under it once; the full date and the count are its spoken text. The strip has one height
 * whatever it holds, and `loading` keeps the days and that height.
 */
export function DayStrip({ days, label, loading = false }: Readonly<{ days: readonly Day[]; label: string; loading?: boolean }>) {
  return (
    <ol aria-busy={loading || undefined} aria-label={label} className="c-days" data-layout="days">
      {days.map((day) => {
        const shown = day.marks.slice(-DAY_CAP);
        const more = day.marks.length - shown.length;
        return (
          <li aria-current={day.today ? "date" : undefined} className="c-day" key={day.id}>
            {!loading && <span className="c-sr">{day.label}</span>}
            <span aria-hidden="true" className="c-day-marks">
              {loading && <Skeleton height={6} />}
              {!loading && shown.map((mark) => {
                const tone = statusTone(mark.kind);
                return tone === "warn" || tone === "err"
                  ? <span className={cx("c-day-mark", "c-day-mark-flag", `c-tone-${tone}`)} key={mark.id} {...valueTip(mark.tip)}><StatusMark kind={mark.kind} /></span>
                  : <span className={cx("c-day-mark", `c-day-mark-${mark.tint}`)} key={mark.id} {...valueTip(mark.tip)} />;
              })}
              {!loading && more > 0 && <span className="c-day-more">+{more}</span>}
            </span>
            <span aria-hidden="true" className="c-day-name">{day.name}</span>
          </li>
        );
      })}
    </ol>
  );
}
