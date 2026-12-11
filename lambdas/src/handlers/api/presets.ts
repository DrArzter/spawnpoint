import type { Identity } from "../../access/domain.ts";
import { findGameModule } from "../../control-plane/game-modules.ts";
import { listDependencies, listVersions, VersionQueryError, type VersionDocuments } from "../../control-plane/game-versions.ts";
import { panelPreset } from "../../control-plane/panel-presets.ts";
import { deletePreset, type PresetDeletionPorts } from "../../control-plane/preset-deletion.ts";
import { specValue, type PresetForm } from "../../control-plane/preset-form.ts";
import type { PanelPresetPorts } from "../../control-plane/s3-panel-presets.ts";
import { errorResponse, parseJsonObject, response, type Response } from "./http.ts";

// Presets made in the console (ADR-0116 section 4): checked, stored once,
// then published to the catalog. A release is built from it as from any preset.
const DELETE_REFUSALS: Readonly<Record<string, number>> = {
  invalid_preset_reference: 400, invalid_delete_confirmation: 400, unknown_preset: 404,
  preset_in_repository: 409, preset_building: 409, catalog_changed: 409,
};

export function presetsFeature(ports: PanelPresetPorts, documents: VersionDocuments, deletion?: PresetDeletionPorts) {
  return {
    // ADR-0119: a console preset leaves the catalog; its worlds stay, and its releases are offered to retirement.
    async deletePreset(identity: Identity, gameId: string, presetId: string, body: string | undefined): Promise<Response> {
      if (deletion === undefined || findGameModule(gameId) === undefined) return errorResponse(404, "not_found");
      const input = parseJsonObject({ body });
      if (Object.keys(input).some((key) => key !== "confirmation")) return errorResponse(400, "invalid_delete_confirmation");
      const result = await deletePreset(deletion, { gameId, presetId, confirmation: input.confirmation, requestedBy: `identity:${identity.id}` });
      if (result.status === "refused") return errorResponse(DELETE_REFUSALS[result.error] ?? 400, result.error);
      console.info(JSON.stringify({ event: "preset_deleted", gameId, presetId, ...result, requestedBy: `identity:${identity.id}` }));
      return response(202, { gameId, presetId, ...result });
    },

    async createPreset(identity: Identity, gameId: string, body: string | undefined): Promise<Response> {
      const module = findGameModule(gameId);
      if (module === undefined) return errorResponse(404, "not_found");
      // The console makes the presets its game's schema describes a form for.
      const form = module.presetForm;
      if (module.presetSchema === null || form === null) return errorResponse(404, "game_has_no_presets");
      // A body that is not one JSON object is the dispatcher's 400 (invalid_json).
      const input = parseJsonObject({ body });
      const result = panelPreset(module, input);
      if ("errors" in result) return errorResponse(400, "invalid_preset", { problems: result.errors });
      const { preset } = result;
      // Only what the form sets: a runtime image or any other key stays in reviewed Git presets.
      const formPaths = new Set(form.fields.map((field) => field.path));
      const extra = leafPaths(input.spec).filter((path) => !formPaths.has(path));
      if (extra.length > 0) return errorResponse(400, "invalid_preset", { problems: extra.map((path) => `spec.${path}: not set from the console`) });
      const listRefusal = await listFieldRefusal(form, input.spec, documents);
      if (listRefusal !== null) return listRefusal;
      if ((await ports.presetIds(gameId)).includes(preset.id)) return errorResponse(409, "preset_exists");
      // Two requests for one new id: the first revision to claim it keeps it.
      if (!await ports.claim(preset)) return errorResponse(409, "preset_exists");
      try {
        await ports.write(preset);
        await ports.publish(preset);
      } catch (error) {
        console.error("preset_publish_failed", { gameId, presetId: preset.id, errorName: error instanceof Error ? error.name : "UnknownError" });
        return errorResponse(503, "preset_publish_failed");
      }
      console.info(JSON.stringify({ event: "preset_created", gameId, presetId: preset.id, revision: preset.digest, requestedBy: `identity:${identity.id}` }));
      return response(202, { gameId, presetId: preset.id, revision: preset.digest });
    },
  };
}

// Every list field the spec fills names a value from its list, read with the spec's own values.
async function listFieldRefusal(form: PresetForm, spec: unknown, documents: VersionDocuments): Promise<Response | null> {
  for (const [path, list] of Object.entries(form.lists)) {
    const value = specValue(spec, path);
    if (value === undefined) continue;
    const values = Object.fromEntries(listDependencies(list).flatMap((dependency) => {
      const given = specValue(spec, dependency);
      return given === undefined ? [] : [[dependency, given]];
    }));
    let versions;
    try {
      versions = await listVersions(list, values, documents);
    } catch (error) {
      if (error instanceof VersionQueryError) return errorResponse(400, "invalid_preset", { problems: [`spec.${path}: has no list for this preset`] });
      return errorResponse(502, "version_list_unavailable");
    }
    if (!versions.some((listed) => listed.id === value)) return errorResponse(400, "invalid_preset", { problems: [`spec.${path}: not a listed version`] });
  }
  return null;
}

function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return prefix === "" ? [] : [prefix];
  return Object.entries(value).flatMap(([key, item]) => leafPaths(item, prefix === "" ? key : `${prefix}.${key}`));
}
