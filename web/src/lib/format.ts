import { intlLocale, t } from "../i18n";
const dateTime = new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
const time = new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium" });

/** A time as the API gives it: an ISO string, epoch seconds, or absent. */
export type Instant = string | number | null | undefined;

function parse(value: Instant): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed;
}

export function formatDateTime(value: Instant, fallback = t("ui.unknownTime")): string {
  const parsed = parse(value);
  return parsed ? dateTime.format(parsed) : fallback;
}

export function formatTime(value: Instant, fallback = t("ui.unknownTime")): string {
  const parsed = parse(value);
  return parsed ? time.format(parsed) : fallback;
}

export function formatDate(value: Instant, fallback = t("ui.unknownDate")): string {
  const parsed = parse(value);
  return parsed ? date.format(parsed) : fallback;
}

const weekday = new Intl.DateTimeFormat(intlLocale(), { weekday: "short" });
const dayInFull = new Intl.DateTimeFormat(intlLocale(), { weekday: "long", day: "numeric", month: "long" });

/** A calendar day from its local midnight in milliseconds: "Sat" for a column, "Saturday 19 December" for speech. */
export function formatDay(start: number): Readonly<{ name: string; full: string }> {
  return { name: weekday.format(start), full: dayInFull.format(start) };
}

const dateNoYear = new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric" });

// A timestamp read in a column is two things that must each stay whole: the day
// and the clock. Split here so the view can decide where a line may break, and
// drop the year while it is the current one — `full` keeps what was dropped.
export function formatStamp(value: Instant): Readonly<{ iso: string; date: string; time: string; full: string }> | null {
  const parsed = parse(value);
  if (parsed === null) return null;
  const thisYear = parsed.getFullYear() === new Date().getFullYear();
  return {
    iso: parsed.toISOString(),
    date: thisYear ? dateNoYear.format(parsed) : date.format(parsed),
    time: time.format(parsed),
    full: dateTime.format(parsed),
  };
}

// The one set of binary byte units, for sizes and for rates. Decimals per unit:
// none for bytes and KiB, one for MiB, two for GiB, so a value keeps its width.
const BYTE_UNIT_IDS = ["ui.unitB", "ui.unitKiB", "ui.unitMiB", "ui.unitGiB"] as const;
export const BYTE_DECIMALS = [0, 0, 1, 2] as const;

/** Which binary unit fits `bytes`: 0 for B up to 3 for GiB. */
export function bytePower(bytes: number): number {
  if (bytes < 1024) return 0;
  return Math.min(BYTE_UNIT_IDS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
}

export function byteUnit(power: number): string {
  return t(BYTE_UNIT_IDS[power]!);
}

export function formatBytes(bytes: number): string {
  const power = bytePower(bytes);
  const value = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: BYTE_DECIMALS[power], maximumFractionDigits: BYTE_DECIMALS[power] }).format(bytes / 1024 ** power);
  return `${value} ${byteUnit(power)}`;
}

export function shortDigest(value: string, length = 12): string {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

export function shortCommit(value: string): string {
  return value.slice(0, 7);
}

// A preset is identified by a repository and the commit that was built, and the
// commit is the half worth following: the repository root shows whatever is
// there today, which is not what this build came from.
export function commitUrl(repository: string, commit: string): string {
  const base = repository.replace(/\.git$/, "").replace(/\/$/, "");
  return /^https?:\/\/(www\.)?github\.com\//.test(base) ? `${base}/commit/${commit}` : base;
}

export function repositoryName(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
}

export function capitalize(value: string): string {
  return value.length === 0 ? value : `${value[0]!.toUpperCase()}${value.slice(1)}`;
}

/** Which day of its life a thing that began at `since` is in: 1 on the first day; null when the start is unknown. */
export function dayNumber(since: string | null | undefined, now: number): number | null {
  const start = since ? Date.parse(since) : Number.NaN;
  if (Number.isNaN(start)) return null;
  return Math.floor(Math.max(0, now - start) / 86_400_000) + 1;
}

/** How long since `since`: h:mm:ss under a day, "2 d 5 h" past it; null when the start is unknown. */
export function formatUptime(since: string | null | undefined, now: number): string | null {
  const start = since ? Date.parse(since) : Number.NaN;
  if (Number.isNaN(start)) return null;
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(seconds / 3600);
  if (hours >= 24) return t("ui.floorDValueH", { floor: Math.floor(hours / 24), value: hours % 24 });
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
