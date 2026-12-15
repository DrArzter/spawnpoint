import type { Identity } from "../../access/domain.ts";
import { findGameModule } from "../../control-plane/game-modules.ts";
import { listDependencies, listVersions, VersionQueryError, type VersionDocuments } from "../../control-plane/game-versions.ts";
import { panelPreset } from "../../control-plane/panel-presets.ts";
import { deletePreset, type PresetDeletionPorts } from "../../control-plane/preset-deletion.ts";
import { specValue, type PresetForm } from "../../control-plane/preset-form.ts";
import { ModSourceUnavailable } from "../../control-plane/mod-collections.ts";
import { presetModChanges, withCollectionSnapshots, type CollectionSources } from "../../control-plane/preset-mods.ts";
import { workshopId } from "../../domain/mod-collection-changes.ts";
import type { PanelPresetPorts } from "../../control-plane/s3-panel-presets.ts";
import { errorResponse, parseJsonObject, response, type Response } from "./http.ts";

// Presets made in the console (ADR-0116 section 4): checked, stored once,
// then published to the catalog. A release is built from it as from any preset.
const DELETE_REFUSALS: Readonly<Record<string, number>> = {
  invalid_preset_reference: 400, invalid_delete_confirmation: 400, unknown_preset: 404,
  preset_in_repository: 409, preset_building: 409, catalog_changed: 409,
};

export function presetsFeature(ports: PanelPresetPorts, documents: VersionDocuments, deletion?: PresetDeletionPorts, collections: CollectionSources = {}, now: () => Date = () => new Date()) {
  return {
    // ADR-0118 section 7: the collection a link names, as its source has it now, before a preset is saved with it.
    async previewCollection(gameId: string, link: string | undefined): Promise<Response> {
      const field = findGameModule(gameId)?.presetForm?.fields.find((candidate) => candidate.kind === "collection");
      const source = field?.source === undefined ? undefined : collections[field.source];
      if (source === undefined) return errorResponse(404, "not_found");
      const id = link === undefined ? null : workshopId(link);
      if (id === null) return errorResponse(400, "invalid_collection");
      try {
        const collection = await source.read(id);
        return collection === null ? errorResponse(404, "unknown_collection") : response(200, collection);
      } catch (error) {
        if (error instanceof ModSourceUnavailable) return errorResponse(502, "mod_source_unavailable");
        throw error;
      }
    },

    // ADR-0118 section 7: what changed in the collection since the preset's current revision took its snapshot.
    async modChanges(gameId: string, presetId: string): Promise<Response> {
      const form = findGameModule(gameId)?.presetForm;
      if (form === null || form === undefined || ports.revision === undefined) return errorResponse(404, "not_found");
      const document = await ports.revision(gameId, presetId);
      if (document === null) return errorResponse(404, "unknown_preset");
      try {
        const changes = await presetModChanges(form, (document as { spec?: unknown }).spec, collections, now());
        return changes === null ? errorResponse(404, "preset_has_no_collection") : response(200, changes);
      } catch (error) {
        if (error instanceof ModSourceUnavailable) return errorResponse(502, "mod_source_unavailable");
        throw error;
      }
    },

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
      // Only what the form sets: a runtime image or any other key stays in reviewed Git presets.
      const formPaths = new Set(form.fields.map((field) => field.path));
      const extra = leafPaths(input.spec).filter((path) => !formPaths.has(path));
      if (extra.length > 0) return errorResponse(400, "invalid_preset", { problems: extra.map((path) => `spec.${path}: not set from the console`) });
      // A collection field names a link; the revision keeps the collection's id and its snapshot (ADR-0118 section 7).
      let snapshot;
      try {
        snapshot = await withCollectionSnapshots(form, input.spec, collections);
      } catch (error) {
        if (error instanceof ModSourceUnavailable) return errorResponse(502, "mod_source_unavailable");
        throw error;
      }
      if ("problem" in snapshot) return errorResponse(400, "invalid_preset", { problems: [snapshot.problem] });
      const result = panelPreset(module, { ...input, spec: snapshot.spec });
      if ("errors" in result) return errorResponse(400, "invalid_preset", { problems: result.errors });
      const { preset } = result;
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
