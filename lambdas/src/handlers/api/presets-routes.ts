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
  // ADR-0119: a console preset only; its worlds stay, and releases no world holds are retired.
  "DELETE /games/{gameId}/presets/{presetId}": permissionRoute("preset.delete", (identity, event) =>
    deployedPresets.deletePreset(identity, parameter(event, "gameId"), parameter(event, "presetId"), event.body), {
    name: "delete_preset", title: "Delete preset", effect: "write", destructive: true,
    description: "Delete a preset made in the console. Its worlds keep working on the releases they hold; each release no world or backup holds is retired. A preset from a repository is deleted in its repository.",
    input: { confirmation: { type: "string", description: "The preset's id again, to confirm" } },
    required: ["confirmation"],
  }),
};
