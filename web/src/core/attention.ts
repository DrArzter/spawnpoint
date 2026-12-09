import type { Action } from "./actions";
import type { AttentionRow, Loading, RequestSummary, WorldRow } from "./models";
import { buildStatus, stopFailureText } from "./status";
import type { ControlPlaneSnapshot, Game, Preset, World } from "../model";
import { accessItemHash, routeHash } from "../routing";
import { failedStop, operationsBlockingWorld } from "../session";
import { t } from "../i18n";

/** Who sees Needs attention: release.read for its builds and releases, access.manage for its access row (plan step 6). */
export function attentionShown(granted: ReadonlySet<string>): boolean {
  return granted.has("release.read") || granted.has("access.manage");
}

/** Release drift (plan step 6): a world set to a release it does not run yet. A world never started runs none, which is no drift. */
function releaseDrift(world: World): Readonly<{ active: string; desired: string }> | null {
  const { activeRelease: active, desiredRelease: desired } = world.release;
  if (world.materialization === "archived" || !active || !desired || active === desired) return null;
  return { active, desired };
}

/**
 * The root Home's Needs attention (plan step 6), most urgent first: a stop that did not finish, a failed build, a
 * world whose release drifts (set to one it does not run), and one row for the access requests waiting. Each row is
 * its subject, its reason in words and at most one action; the whole row opens where it is dealt with. Each kind shows by
 * its own permission. Null when the person sees none of them.
 */
export function attentionRows(input: Readonly<{
  games: readonly Game[];
  snapshot: ControlPlaneSnapshot | null;
  granted: ReadonlySet<string>;
  requests: Loading<readonly RequestSummary[]> | null;
  worldRow: (game: Game, world: World) => WorldRow;
  buildAction: (game: Game, preset: Preset) => Action | null;
}>): Loading<readonly AttentionRow[]> | null {
  const { games, snapshot, granted, requests, worldRow, buildAction } = input;
  if (!attentionShown(granted)) return null;
  const releases = granted.has("release.read");
  const access = granted.has("access.manage") ? requests : null;
  if (access?.status === "error") return access;
  const worldHref = (game: Game, world: World, worldTab?: "releases") => routeHash({ page: "worlds", accessTab: "users", gameId: game.id, worldId: world.id, ...(worldTab ? { worldTab } : {}) });
  const stops: AttentionRow[] = granted.has("status.read") ? games.flatMap((game) => game.worlds.flatMap((world) => {
    const failure = failedStop(game, world, operationsBlockingWorld(snapshot, world));
    if (!failure) return [];
    const verb = worldRow(game, world).sessionAction?.() ?? null;
    return [{ id: `stop:${game.id}:${world.id}`, status: { kind: "error", label: t("world.stopFailed") }, subject: world.displayName, game, reason: stopFailureText(failure.reason), href: worldHref(game, world), action: verb }];
  })) : [];
  const builds: AttentionRow[] = releases ? games.flatMap((game) => game.presets.flatMap((preset) => preset.buildStatus !== "failed" ? [] : [{
    id: `build:${game.id}:${preset.id}`, status: buildStatus("failed"), subject: preset.displayName, game,
    reason: preset.build?.release ? t("home.buildFailedReason", { release: preset.build.release }) : t("world.buildFailed"),
    href: routeHash({ page: "releases", accessTab: "users", gameId: game.id, worldId: null }), action: buildAction(game, preset),
  }])) : [];
  const drifting: AttentionRow[] = releases ? games.flatMap((game) => game.worlds.flatMap((world) => {
    const drift = releaseDrift(world);
    return drift ? [{ id: `release:${game.id}:${world.id}`, status: { kind: "warning", label: t("home.releaseDrift") }, subject: world.displayName, game, reason: t("home.releaseDriftReason", drift), href: worldHref(game, world, "releases"), action: null }] : [];
  })) : [];
  const waiting = access?.status === "ready" ? access.value : [];
  // The row opens Access at the newest request, as the Access page lists them.
  const newest = [...waiting].sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""))[0];
  const people: AttentionRow[] = newest === undefined ? [] : [{
    id: "access", status: { kind: "pending", label: t("common.accessRequests") }, subject: t("home.requestsCount", { count: waiting.length }), game: null,
    reason: t("home.newestRequest", { name: newest.displayName }), href: accessItemHash("requests", newest.id), action: null,
  }];
  // The snapshot's rows are known before the requests arrive, so the skeleton draws at least those; the access row is not known yet.
  if (access && access.status === "loading") return { status: "loading", least: stops.length + builds.length + drifting.length };
  return { status: "ready", value: [...stops, ...builds, ...drifting, ...people] };
}
