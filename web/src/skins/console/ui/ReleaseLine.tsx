import type { ReleaseStop } from "../../../core/release-line";
import { noteTip } from "../../../components/ui/Tooltip";
import { cx } from "../../../lib/cx";

/** The most ticks a stop draws; the line's words name every world. */
const MOST_TICKS = 6;

/**
 * Releases as a line, oldest at the start and the latest at the end, joined by a rule: each release by its name, and
 * one tick after the name for each world that stands on it. A release that holds a world reads strong, the latest in
 * plain ink and the rest faint, so a row shows which worlds are behind. `label` says the same in words, as the
 * tooltip and the accessible name. Releases the line leaves out are a count in their place. The ticks are a data mark
 * (the accent), never a status. Nothing is drawn for no stops.
 */
export function ReleaseLine({ stops, label, className }: Readonly<{ stops: readonly ReleaseStop[]; label: string; className?: string }>) {
  if (stops.length === 0) return null;
  const last = stops.length - 1;
  return (
    <span aria-label={label} className={cx("c-rline", className)} {...noteTip(label)} role="img">
      {stops.map((stop, index) => "skipped" in stop
        ? <span aria-hidden="true" className="c-rline-stop c-rline-skip" key={`+${index}`}>+{stop.skipped}</span>
        : (
          <span aria-hidden="true" className={cx("c-rline-stop", stop.worlds.length > 0 && "c-rline-held", index === last && "c-rline-latest")} data-release={stop.release} key={stop.release}>
            {stop.release}
            {stop.worlds.length > 0 && <span className="c-rline-ticks">{stop.worlds.slice(0, MOST_TICKS).map((world) => <i key={world} />)}</span>}
          </span>
        ))}
    </span>
  );
}
