import type { Identity } from "../../access/domain.ts";
import { findGameModule } from "../../control-plane/game-modules.ts";
import { listDependencies, listVersions, VersionQueryError, type VersionDocuments } from "../../control-plane/game-versions.ts";
import { panelPreset } from "../../control-plane/panel-presets.ts";
import { specValue } from "../../control-plane/preset-form.ts";
import type { PanelPresetPorts } from "../../control-plane/s3-panel-presets.ts";
import { errorResponse, InvalidBodyError, parseJsonObject, response, type Response } from "./http.ts";

// Presets made in the console (ADR-0116 section 4): checked, stored once,
// then published to the catalog. A release is built from it as from any preset.
export function presetsFeature(ports: PanelPresetPorts, documents: VersionDocuments) {
  return {
    async createPreset(identity: Identity, gameId: string, body: string | undefined): Promise<Response> {
      const module = findGameModule(gameId);
      if (module === undefined) return errorResponse(404, "not_found");
      // The console makes the presets its game's schema describes a form for.
      const form = module.presetForm;
      if (module.presetSchema === null || form === null) return errorResponse(404, "game_has_no_presets");
      let input;
      try {
        input = parseJsonObject({ body });
      } catch (error) {
        if (error instanceof InvalidBodyError) return errorResponse(400, "invalid_preset", { problems: ["body: must be a JSON object"] });
        throw error;
      }
      const result = panelPreset(module, input);
      if ("errors" in result) return errorResponse(400, "invalid_preset", { problems: result.errors });
      const { preset } = result;
      // Every list field the spec fills names a value from its list, read with the spec's own values.
      for (const [path, list] of Object.entries(form.lists)) {
        const value = specValue(input.spec, path);
        if (value === undefined) continue;
        const values = Object.fromEntries(listDependencies(list).flatMap((dependency) => {
          const given = specValue(input.spec, dependency);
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
      if ((await ports.presetIds(gameId)).includes(preset.id)) return errorResponse(409, "preset_exists");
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
