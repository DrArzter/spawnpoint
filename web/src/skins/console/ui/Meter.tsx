import { cx } from "../../../lib/cx";
import { StatusMark } from "./Status";
import { t } from "../../../i18n";

/** From this share a meter takes the warn tone and the warning mark. */
export const METER_WARN = 85;

/**
 * A share of a whole, as a bar and its value: a host's CPU or memory. The value is mono at a fixed width, so a
 * column of meters starts on one edge; from 85% the fill is the warn tone and the value carries the warning mark.
 * The 6-hour peak is the tooltip. The fill draws in once (A6), not under reduced motion.
 */
export function Meter({ label, value, peak = null }: Readonly<{ label: string; value: number | null; peak?: number | null }>) {
  const shown = value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
  const warn = shown !== null && shown >= METER_WARN;
  const tip = peak === null ? undefined : t("home.peak6h", { peak: Math.round(peak) });
  return (
    <span aria-label={label} aria-valuemax={100} aria-valuemin={0} aria-valuenow={shown ?? undefined} aria-valuetext={shown === null ? t("common.unknown") : t("home.percent", { value: shown })} className={cx("c-meter", warn && "c-meter-warn")} data-tip={tip} role="meter" tabIndex={tip ? 0 : undefined /* NOSONAR focusable tooltip trigger */}>
      <span className="c-meter-track"><span className="c-meter-fill" style={{ width: `${shown ?? 0}%` }} /></span>
      <span className="c-meter-value">{warn && <StatusMark kind="warning" />}{shown === null ? "—" : t("home.percent", { value: shown })}</span>
    </span>
  );
}
