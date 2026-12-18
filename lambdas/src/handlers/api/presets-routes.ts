import { parameter } from "./http.ts";
import { deployedPresets } from "./presets-wiring.ts";
import { permissionRoute, type Route } from "./routing.ts";

export const presetsRoutes: Readonly<Record<string, Route>> = {
  // ADR-0116: a preset made in the console, then built like any other.
  "POST /games/{gameId}/presets": permissionRoute("preset.create", (identity, event) =>
    deployedPresets.createPreset(identity, parameter(event, "gameId"), event.body), {
    name: "create_preset", title: "Create preset", effect: "write", consequence: "reversible",
    description: "Make a preset of a game in the console: an id, a name and the game's spec (its versions come from list_game_versions). It appears in the catalog within a minute, unbuilt; build it with build_release.",
    input: {
      id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,31}$", description: "The preset's id, lowercase letters, digits and hyphens" },
      displayName: { type: "string", description: "The preset's name, 1 to 80 characters" },
      spec: { type: "object", description: "The game's preset spec, with the fields its preset form in get_control_plane names" },
    },
    required: ["id", "displayName", "spec"],
  }),
  // ADR-0118 section 7: a collection as its source has it now, read before a preset is saved with it.
  "GET /games/{gameId}/mod-collections": permissionRoute("preset.create", (_identity, event) =>
    deployedPresets.previewCollection(parameter(event, "gameId"), event.queryStringParameters?.link), {
    name: "preview_mod_collection", title: "Preview mod collection", effect: "read",
    description: "Read a mod collection that a preset of this game can follow (a Steam Workshop collection, for a game whose presets follow one): its title and its items in order, each with its newest upload id and update time, and the ids the Workshop no longer gives.",
    input: { link: { type: "string", description: "The collection's link or id" } },
    required: ["link"],
  }),
  // ADR-0118 section 7: what changed in the collection since the preset's current revision took its snapshot.
  "GET /games/{gameId}/presets/{presetId}/mod-changes": permissionRoute("release.read", (_identity, event) =>
    deployedPresets.modChanges(parameter(event, "gameId"), parameter(event, "presetId")), {
    name: "get_mod_changes", title: "Check preset mods", effect: "read",
    description: "Compare the collection a console preset follows with the snapshot its current revision took: items added, removed, updated (a new upload) or gone from the Workshop, and whether the order changed. It changes nothing.",
  }),
  // ADR-0119: a console preset only; its worlds stay, and releases no world holds are retired.
  "DELETE /games/{gameId}/presets/{presetId}": permissionRoute("preset.delete", (identity, event) =>
    deployedPresets.deletePreset(identity, parameter(event, "gameId"), parameter(event, "presetId"), event.body), {
    name: "delete_preset", title: "Delete preset", effect: "write", consequence: "consequential", destructive: true,
    description: "Delete a preset made in the console. Its worlds keep working on the releases they hold; each release no world or backup holds is retired. A preset from a repository is deleted in its repository.",
    input: { confirmation: { type: "string", description: "The preset's id again, to confirm" } },
    required: ["confirmation"],
  }),
};
