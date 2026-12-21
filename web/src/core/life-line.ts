import type { BackupEntry } from "../api/contract";
import { t } from "../i18n";
import type { Wipe } from "../model";

const DAY = 86_400_000;

/** The most wipes a line draws, and the most backups one wipe draws, so a line fits a phone. */
export const LIFE_SPANS = 6;
export const LIFE_MARKS = 40;
/** The most month notches one wipe draws; a longer wipe draws none. */
export const LIFE_MONTHS = 36;

/** One backup on a wipe: where it stands in the wipe (0 at its start, 1 at its end) and its size against the largest. */
export type LifeMark = Readonly<{ key: string; at: number; weight: number; storedAt: string; sizeBytes: number }>;

/** One wipe of a world's life: when it ran, for how many days, the backups taken in it, and where its months turn (0 to 1). */
export type LifeSpan = Readonly<{ id: string; number: number; from: number; to: number; days: number; current: boolean; release: string; marks: readonly LifeMark[]; months: readonly number[] }>;

/** A world's life as a line: its newest wipes, oldest first, after a count of the older ones it leaves out. */
export type Life = Readonly<{ skipped: number; spans: readonly LifeSpan[]; from: number | null }>;

/** Where each month begins inside a span of time, as shares of it; none for a span too long to notch. */
function monthTurns(from: number, to: number): number[] {
  const turns: number[] = [];
  const start = new Date(from);
  for (let month = new Date(start.getFullYear(), start.getMonth() + 1, 1); month.getTime() < to; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
    if (turns.length === LIFE_MONTHS) return [];
    turns.push((month.getTime() - from) / (to - from));
  }
  return turns;
}

/**
 * A world's wipes as spans of one line that ends now, with each backup placed in the wipe it belongs to (by its wipe,
 * else by its time). A wipe with no closing time ends where the next one begins; the current one ends now. A wipe or
 * a backup whose time cannot be read is left out.
 */
export function lifeLine(wipes: readonly Wipe[], backups: readonly BackupEntry[], now: number): Life {
  const ordered = [...wipes].filter((wipe) => !Number.isNaN(Date.parse(wipe.createdAt))).sort((a, b) => a.number - b.number);
  const largest = backups.reduce((most, entry) => Math.max(most, entry.sizeBytes), 0);
  const all = ordered.map((wipe, index): LifeSpan => {
    const from = Date.parse(wipe.createdAt);
    const next = ordered[index + 1];
    const closed = wipe.closedAt === null ? Number.NaN : Date.parse(wipe.closedAt);
    const end = wipe.state === "current" ? now : Number.isNaN(closed) ? (next ? Date.parse(next.createdAt) : now) : closed;
    const to = Math.max(from, end);
    const marks = backups
      .map((entry) => ({ entry, time: Date.parse(entry.storedAt) }))
      .filter(({ entry, time }) => !Number.isNaN(time) && (entry.generationId === null ? time >= from && time <= to : entry.generationId === wipe.id))
      .sort((a, b) => a.time - b.time)
      .slice(-LIFE_MARKS)
      .map(({ entry, time }): LifeMark => ({
        key: entry.key,
        at: to === from ? 1 : Math.min(1, Math.max(0, (time - from) / (to - from))),
        weight: largest === 0 ? 1 : entry.sizeBytes / largest,
        storedAt: entry.storedAt,
        sizeBytes: entry.sizeBytes,
      }));
    return { id: wipe.id, number: wipe.number, from, to, days: Math.floor((to - from) / DAY) + 1, current: wipe.state === "current", release: wipe.originRelease, marks, months: monthTurns(from, to) };
  });
  const spans = all.slice(-LIFE_SPANS);
  return { skipped: all.length - spans.length, spans, from: spans[0]?.from ?? null };
}

/** The line in words, for a screen reader: "2 wipes · 264 days · 2 backups". */
export function lifeWords(life: Life, now: number): string {
  const backups = life.spans.reduce((count, span) => count + span.marks.length, 0);
  const days = life.from === null ? 0 : Math.floor(Math.max(0, now - life.from) / DAY) + 1;
  return [
    t("life.wipes", { count: life.spans.length + life.skipped }),
    t("life.days", { count: days }),
    backups > 0 ? t("life.backups", { count: backups }) : null,
  ].filter(Boolean).join(" · ");
}
