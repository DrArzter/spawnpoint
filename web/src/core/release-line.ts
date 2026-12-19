import { compareReleases } from "./release-order";

/** One release on a line and the names of the worlds that stand on it, or a run of releases the line leaves out. */
export type ReleaseStop = Readonly<{ release: string; worlds: readonly string[] }> | Readonly<{ skipped: number }>;

/** The most releases a line names, and the most letters their names may add up to, so a line fits a table cell. */
export const RELEASE_LINE_STOPS = 4;
export const RELEASE_LINE_LETTERS = 24;

/** The releases of a preset, oldest first, each once. */
function ordered(releases: readonly string[]): string[] {
  return [...new Set(releases)].sort(compareReleases);
}

/** As many of the newest names as fit the line: at least one, at most `RELEASE_LINE_STOPS`. */
function newestThatFit(names: readonly string[], most = RELEASE_LINE_STOPS): string[] {
  const kept: string[] = [];
  let letters = 0;
  for (const name of [...names].reverse()) {
    if (kept.length > 0 && (kept.length >= most || letters + name.length > RELEASE_LINE_LETTERS)) break;
    kept.unshift(name);
    letters += name.length;
  }
  return kept;
}

/**
 * A preset's line: its newest releases, oldest first, each with the worlds that stand on it, after a count of the
 * older ones it leaves out. A world stands on the release it runs, else on the one it is set to; a world on a release
 * the line leaves out, or that the preset no longer lists, stands nowhere on it.
 */
export function presetLine(releases: readonly string[], worlds: readonly Readonly<{ name: string; release: string | null }>[]): readonly ReleaseStop[] {
  const all = ordered(releases);
  const shown = newestThatFit(all);
  const stops: ReleaseStop[] = shown.map((release) => ({ release, worlds: worlds.filter((world) => world.release === release).map((world) => world.name) }));
  return all.length > shown.length ? [{ skipped: all.length - shown.length }, ...stops] : stops;
}

/**
 * A world's line: the release it stands on, then the newer releases of its preset up to the latest, so a world that
 * is behind shows what is ahead of it. Releases between that do not fit are a count. Empty when the preset does not
 * list the world's release.
 */
export function worldLine(releases: readonly string[], world: Readonly<{ name: string; release: string | null }>): readonly ReleaseStop[] {
  const all = ordered(releases);
  const at = world.release === null ? -1 : all.indexOf(world.release);
  if (at < 0) return [];
  const own: ReleaseStop = { release: all[at]!, worlds: [world.name] };
  const ahead = all.slice(at + 1);
  const shown = ahead.length === 0 ? [] : newestThatFit(ahead, RELEASE_LINE_STOPS - 1);
  const skipped = ahead.length - shown.length;
  return [own, ...(skipped > 0 ? [{ skipped }] : []), ...shown.map((release) => ({ release, worlds: [] }))];
}

/** How many of the preset's releases are newer than `release`; null when the preset does not list it. */
export function releasesBehind(releases: readonly string[], release: string | null): number | null {
  const all = ordered(releases);
  const at = release === null ? -1 : all.indexOf(release);
  return at < 0 ? null : all.length - 1 - at;
}
