import type { InboxRow } from "./models";

/** One local calendar day of the inbox: its midnight, and the entries that arrived in it, oldest first. */
export type WeekDay = Readonly<{ start: number; today: boolean; rows: readonly InboxRow[] }>;

/**
 * The last `days` local days, today last, each with the inbox entries of that day. It reads only what the inbox
 * holds (ADR-0113 keeps an entry 30 days), so it is the person's own week: the topics their inbox takes.
 */
export function weekOf(rows: readonly InboxRow[], now: number, days = 7): readonly WeekDay[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const week: { start: number; today: boolean; rows: InboxRow[] }[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    // By calendar, not by 24 hours: a day a clock change made 23 or 25 hours long is still one day.
    const day = new Date(midnight);
    day.setDate(midnight.getDate() - back);
    week.push({ start: day.getTime(), today: back === 0, rows: [] });
  }
  for (const row of [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const at = Date.parse(row.at);
    if (Number.isNaN(at) || at > now) continue;
    const day = week.findLast((candidate) => candidate.start <= at);
    if (day) day.rows.push(row);
  }
  return week;
}
