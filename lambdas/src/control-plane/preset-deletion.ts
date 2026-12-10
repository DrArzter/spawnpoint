import { parsePresetCatalog, type PresetObservation } from "./preset-catalog.ts";
import type { CatalogStore } from "./release-retirement.ts";
import { retirementConfirmation } from "./release-retirement.ts";

/*
 * Deleting a console preset (ADR-0119). The preset leaves the catalog, its
 * worlds stay as orphans, and each of its releases is offered to retirement,
 * which keeps every release a world or a backup still holds. The id stays
 * claimed, so it is not taken again: the catalog builder finds a preset's
 * releases by its id.
 */

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const CATALOG_ATTEMPTS = 4;

export type PresetDeletionPorts = Readonly<{
  catalogs: CatalogStore;
  /** Marks the id's claim deleted. A repeat changes nothing. */
  retireClaim(gameId: string, presetId: string): Promise<void>;
  /** True when the id's claim is marked deleted. */
  claimRetired(gameId: string, presetId: string): Promise<boolean>;
  /** Queues the retirement of one release; the retirement decides. */
  offer(request: Readonly<{ gameId: string; presetId: string; release: string; confirmation: string; requestedBy: string }>): Promise<void>;
}>;

export type PresetDeletion =
  | Readonly<{ status: "deleted"; releases: number; offered: number }>
  | Readonly<{ status: "already_deleted" }>
  | Readonly<{ status: "refused"; error: "invalid_preset_reference" | "invalid_delete_confirmation" | "unknown_preset" | "preset_in_repository" | "preset_building" | "catalog_changed" }>;

/** The catalog without one preset, or null when it does not list it. */
export function catalogWithoutPreset(document: unknown, presetId: string): unknown {
  const root = structuredClone(document) as { presets?: Array<Record<string, unknown>> };
  if (!Array.isArray(root.presets) || !root.presets.some((preset) => preset.id === presetId)) return null;
  root.presets = root.presets.filter((preset) => preset.id !== presetId);
  return root;
}

function findPreset(document: unknown, gameId: string, presetId: string): PresetObservation | null {
  const presets = parsePresetCatalog(document, gameId);
  if (presets === null) throw new Error("invalid_preset_catalog");
  return presets.find((preset) => preset.id === presetId) ?? null;
}

export async function deletePreset(
  ports: PresetDeletionPorts,
  request: Readonly<{ gameId: string; presetId: string; confirmation: unknown; requestedBy: string }>,
): Promise<PresetDeletion> {
  const { gameId, presetId, requestedBy } = request;
  if (!ID.test(gameId) || !ID.test(presetId)) return { status: "refused", error: "invalid_preset_reference" };
  if (request.confirmation !== presetId) return { status: "refused", error: "invalid_delete_confirmation" };
  for (let attempt = 0; attempt < CATALOG_ATTEMPTS; attempt += 1) {
    const catalog = await ports.catalogs.read(gameId);
    const preset = catalog === null ? null : findPreset(catalog.document, gameId, presetId);
    if (catalog === null || preset === null) {
      return await ports.claimRetired(gameId, presetId) ? { status: "already_deleted" } : { status: "refused", error: "unknown_preset" };
    }
    // A GitHub preset is deleted in its repository: the next publish would bring it back.
    if (preset.source.kind !== "panel") return { status: "refused", error: "preset_in_repository" };
    if (preset.buildStatus === "building") return { status: "refused", error: "preset_building" };
    // The claim first: a deletion stopped after it leaves a listed preset whose id no new preset can take.
    await ports.retireClaim(gameId, presetId);
    const next = catalogWithoutPreset(catalog.document, presetId);
    if (next === null || parsePresetCatalog(next, gameId) === null) throw new Error("invalid_preset_catalog");
    if (await ports.catalogs.write(gameId, next, catalog.etag) !== "written") continue; // NOSONAR retried on a lost race only
    let offered = 0;
    for (const release of preset.releases) {
      const ref = { gameId, presetId, release };
      try {
        await ports.offer({ ...ref, confirmation: retirementConfirmation(ref), requestedBy }); // NOSONAR one queued call each
        offered += 1;
      } catch (error) {
        // The release stays held and live; a later purge offers it again.
        console.error("preset_release_offer_failed", { gameId, presetId, release, errorName: error instanceof Error ? error.name : "UnknownError" });
      }
    }
    return { status: "deleted", releases: preset.releases.length, offered };
  }
  return { status: "refused", error: "catalog_changed" };
}
