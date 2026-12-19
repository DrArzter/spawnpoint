import { formatDateTime, type Instant } from "../../../lib/format";
import { useNow } from "./Flashbar";
import { t } from "../../../i18n";
import { valueTip } from "../../../components/ui/Tooltip";

/** Milliseconds since the epoch for a time given as milliseconds or an ISO string; NaN when unknown. */
export function instantMs(at: Instant): number {
  if (typeof at === "number") return at;
  return at ? Date.parse(at) : Number.NaN;
}

/**
 * "just now", "8 min ago", "3 h ago", "2 d ago"; empty when the time is unknown. Each unit is floored, so an age never
 * reads more than the time that has passed (90 min is "1 h ago", beside a clock that says 1:30:00).
 */
export function relativeTime(at: Instant, now: number): string {
  const time = instantMs(at);
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 60) return t("ui.justNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("ui.minutesMinAgo", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t("ui.hoursHAgo", { hours });
  return t("ui.roundDAgo", { round: Math.floor(hours / 24) });
}

/** A relative time that changes its text once a clock tick, with the full time as its tooltip. */
export function Ago({ at, prefix }: Readonly<{ at: Instant; prefix?: string }>) {
  const now = useNow(at !== null && at !== undefined);
  const text = relativeTime(at, now);
  if (!text) return <span className="c-faint">—</span>;
  const iso = new Date(typeof at === "number" ? at : Date.parse(at as string)).toISOString();
  return <time dateTime={iso} {...valueTip(formatDateTime(at))}>{prefix ? `${prefix} ${text}` : text}</time>;
}
