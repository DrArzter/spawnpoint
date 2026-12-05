import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";
import { StatusMark } from "./Status";
import { t } from "../../../i18n";

/** From this share a meter takes the warn tone and the warning mark. */
export const METER_WARN = 85;

/**
 * The path of a trend in a 0..(n-1) by 0..100 box, y down: a gap (null) breaks the line, so a host that reported
 * nothing for a while shows no invented reading. Empty when fewer than two readings stand side by side.
 */
export function sparkPath(trend: readonly (number | null)[]): string {
  let path = "";
  let open = false;
  trend.forEach((value, index) => {
    if (value === null) { open = false; return; }
    const y = 100 - Math.max(0, Math.min(100, value));
    path += `${open ? "L" : "M"}${index} ${Math.round(y * 10) / 10}`;
    open = true;
  });
  return /L/.test(path) ? path : "";
}

/**
 * A share of a whole and its value: a host's CPU or memory. The value is mono at a fixed width, so a column of
 * meters starts on one edge; from 85% the fill is the warn tone and the value carries the warning mark. The 6-hour
 * peak is the tooltip. Without a trend the share is a bar; with one (the last 6 hours, in percent, empty when the host
 * reported nothing) it is a sparkline on a baseline, so a row reads the load's shape and its current value. The bar's
 * fill and the line draw in once (A6), not under reduced motion; the baseline is drawn at once.
 */
export function Meter({ label, value, peak = null, trend }: Readonly<{ label: string; value: number | null; peak?: number | null; trend?: readonly (number | null)[] }>) {
  const shown = value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
  const warn = shown !== null && shown >= METER_WARN;
  const tip = peak === null ? undefined : t("home.peak6h", { peak: Math.round(peak) });
  const line = trend ? sparkPath(trend) : "";
  return (
    <span aria-label={label} aria-valuemax={100} aria-valuemin={0} aria-valuenow={shown ?? undefined} aria-valuetext={shown === null ? t("common.unknown") : t("home.percent", { value: shown })} className={cx("c-meter", trend && "c-meter-trend", warn && "c-meter-warn")} data-tip={tip} role="meter" tabIndex={tip ? 0 : undefined /* NOSONAR focusable tooltip trigger */}>
      {trend
        ? (
          <svg aria-hidden="true" className="c-meter-track c-meter-spark" preserveAspectRatio="none" viewBox={`0 0 ${Math.max(trend.length - 1, 1)} 100`}>
            {line && <path className="c-meter-line" d={line} pathLength={1} vectorEffect="non-scaling-stroke" />}
          </svg>
        )
        : <span className="c-meter-track"><span className="c-meter-fill" style={{ width: `${shown ?? 0}%` }} /></span>}
      <span className="c-meter-value">{warn && <StatusMark kind="warning" />}{shown === null ? "—" : t("home.percent", { value: shown })}</span>
    </span>
  );
}

/** A trend Meter's placeholder at its loaded size: the sparkline's box and the value's width. */
export function MeterSkeleton() {
  return (
    <span aria-hidden="true" className="c-meter c-meter-trend">
      <Skeleton className="c-meter-spark" height="var(--c-spark-h)" width="var(--c-spark-w)" />
      <span className="c-meter-value"><Skeleton text width="4ch" /></span>
    </span>
  );
}
