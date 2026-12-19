import type { StageWay, StageWorld } from "../core/door-stage";
import type { Game } from "../model";
import { routeHash } from "../routing";
import { t } from "../i18n";
import { initialState } from "./data";
import { demoUrl } from "./flag";

/*
 * What the front door's stage shows of the product: the demo's own game and world, and the names the other two ways
 * in use for a start. test/door-stage.test.ts holds each of them to the code it names.
 */

const game = initialState().snapshot.games[0]!;
const world = game.worlds[0]!;

export const STAGE_GAME: Game = game;

/** The world the stage plays: the demo's first, at an example address. */
export const stageWorld = (): StageWorld => ({
  game: game.id,
  world: world.displayName,
  release: world.release.activeRelease ?? "1.0",
  address: { value: "play.example.test:25565", connectivity: "raw", network: t("world.publicAddressReachableFrom") },
});

/** Where the stage's links lead: the same world in the demo anyone can drive. */
export const stageLinks = () => ({
  game: demoUrl(routeHash({ page: "worlds", accessTab: "users", gameId: game.id, worldId: null, worldsView: "overview" })),
  worlds: demoUrl(routeHash({ page: "worlds", accessTab: "users", gameId: game.id, worldId: null })),
});

/** What each way in calls a start and a stop: the bot's command, the agent's tools. The panel's are its buttons. */
export const WAY_VERBS: Readonly<Record<Exclude<StageWay, "panel">, Readonly<{ start: string; stop: string | null }>>> = {
  telegram: { start: "/server_start", stop: null },
  agent: { start: "start_world", stop: "stop_world" },
};
