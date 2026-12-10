import { parameter } from "./http.ts";
import { deployedPresets } from "./presets-wiring.ts";
import { permissionRoute, type Route } from "./routing.ts";

export const presetsRoutes: Readonly<Record<string, Route>> = {
  // ADR-0116: a preset made in the console, then built like any other.
  "POST /games/{gameId}/presets": permissionRoute("preset.create", (identity, event) =>
    deployedPresets.createPreset(identity, parameter(event, "gameId"), event.body), {
    name: "create_preset", title: "Create preset", effect: "write",
    description: "Make a preset of a game in the console: an id, a name and the game's spec (for Minecraft, a version from list_game_versions). It appears in the catalog within a minute, unbuilt; build it with build_release.",
    input: {
      id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,31}$", description: "The preset's id, lowercase letters, digits and hyphens" },
      displayName: { type: "string", description: "The preset's name, 1 to 80 characters" },
      spec: { type: "object", description: "The game's preset spec; for Minecraft, {version: <a release>}" },
    },
    required: ["id", "displayName", "spec"],
  }),
};
