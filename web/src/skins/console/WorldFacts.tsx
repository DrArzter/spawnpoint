import type { WorldRow } from "../../core/models";
import type { StatusDescriptor, StatusKind } from "../../core/status";
import { Icon } from "../../icons";
import { Chip } from "./ui/Chip";
import { RunningTime, useNow } from "./ui/Flashbar";
import { Indicator } from "./ui/Indicator";
import { Tick } from "./ui/Tick";
import { dayNumber, formatUptime } from "../../lib/format";
import { t } from "../../i18n";

/*
 * Facts about a world that the game home, the Worlds list and the quick
 * look draw the same way. They are page vocabulary built on the primitives,
 * not primitives themselves.
 */

// The order states read in tiles, the state bar and a status sort (spec §6.1).
const ORDER: readonly StatusKind[] = ["ok", "ready", "progress", "pending", "info", "unknown", "warning", "error", "off", "archived", "absent"];

export function statusRank(status: StatusDescriptor): number {
  return ORDER.indexOf(status.kind);
}

/** The distinct states of some rows, by label, in reading order, with how many rows hold each. */
export function statesOf(rows: readonly WorldRow[]): readonly Readonly<{ status: StatusDescriptor; count: number }>[] {
  const counts = new Map<string, { status: StatusDescriptor; count: number }>();
  for (const row of rows) {
    const known = counts.get(row.status.label);
    if (known) known.count += 1;
    else counts.set(row.status.label, { status: row.status, count: 1 });
  }
  return [...counts.values()].sort((a, b) => statusRank(a.status) - statusRank(b.status));
}

export function hostingLabel(row: WorldRow): string {
  return row.world.placement === "fleet" ? t("world.fleet") : t("world.persistent");
}

const hostingIcon = (row: WorldRow) => row.world.placement === "fleet" ? "bolt" : "dns";

export function HostingChip({ row }: Readonly<{ row: WorldRow }>) {
  return <Chip>{hostingLabel(row)}</Chip>;
}

/** The hosting as an icon alone, its word in the tooltip; it follows a name where the Hosting column drops. */
export function HostingMark({ row, className }: Readonly<{ row: WorldRow; className?: string }>) {
  return <Indicator className={className} icon={hostingIcon(row)} label={hostingLabel(row)} />;
}

/** "Release 1.2 · wipe #3"; the absent wipe as core words it. */
export function releaseLine(row: WorldRow): string {
  const wipe = row.wipe ? `#${row.wipe.number}` : row.wipeAbsent;
  return `${row.releaseSummary} · ${wipe}`;
}

/** A world's wipe and the day it is in, "#2 · day 96", as the world's banner counts it; the absent wipe as core words it. */
export function WipeDay({ row }: Readonly<{ row: WorldRow }>) {
  const now = useNow(false);
  if (!row.wipe) return <span className="c-faint">{row.wipeAbsent}</span>;
  const day = dayNumber(row.wipe.since, now);
  return <>{`#${row.wipe.number}`}{day !== null && <span className="c-faint"> · {t("world.wipeDayShort", { day })}</span>}</>;
}

/** A ticking uptime, "—" when the launch time is unknown. */
export function Uptime({ since }: Readonly<{ since: string | null | undefined }>) {
  const now = useNow(Boolean(since));
  const text = formatUptime(since, now);
  return text === null ? <span className="c-faint">—</span> : <span className="c-mono">{text}</span>;
}

/** Players online, "—" when unknown. The count ticks when a player joins or leaves (A8). */
export function Players({ count }: Readonly<{ count: number | null | undefined }>) {
  if (count === null || count === undefined) return <span className="c-faint">—</span>;
  return <span className="c-players"><Icon name="person" size={16} /><Tick value={count} /></span>;
}

/**
 * How long a world's state has lasted, for a list: the running time of the operation that holds it, else the uptime
 * of its session, else "—". One cell, so a start hands over to the uptime in place. It carries no ETA (the flashbar
 * and the quick look do), so the cell is never wider than an uptime and its column keeps its width.
 */
export function RunningFor({ row }: Readonly<{ row: WorldRow }>) {
  if (row.operation) return <RunningTime since={row.operation.startedAt} />;
  return <Uptime since={row.launchedAt} />;
}
