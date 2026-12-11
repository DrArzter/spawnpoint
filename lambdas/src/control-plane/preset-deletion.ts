import { parsePresetCatalog, type PresetObservation } from "./preset-catalog.ts";
import type { CatalogStore } from "./release-retirement.ts";
import { offerReleases, type OfferRetirement } from "./retirement-offers.ts";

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
  offer: OfferRetirement;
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

function refusalFor(preset: PresetObservation): PresetDeletion | null {
  // A GitHub preset is deleted in its repository: the next publish would bring it back.
  if (preset.source.kind !== "panel") return { status: "refused", error: "preset_in_repository" };
  return preset.buildStatus === "building" ? { status: "refused", error: "preset_building" } : null;
}

async function missingPreset(ports: PresetDeletionPorts, gameId: string, presetId: string): Promise<PresetDeletion> {
  return await ports.claimRetired(gameId, presetId) ? { status: "already_deleted" } : { status: "refused", error: "unknown_preset" };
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
    if (catalog === null || preset === null) return await missingPreset(ports, gameId, presetId);
    const refusal = refusalFor(preset);
    if (refusal !== null) return refusal;
    // The claim first: a deletion stopped after it leaves a listed preset whose id no new preset can take.
    await ports.retireClaim(gameId, presetId);
    const next = catalogWithoutPreset(catalog.document, presetId);
    if (next === null || parsePresetCatalog(next, gameId) === null) throw new Error("invalid_preset_catalog");
    if (await ports.catalogs.write(gameId, next, catalog.etag) !== "written") continue; // NOSONAR retried on a lost race only
    const offered = await offerReleases(ports.offer, preset.releases.map((release) => ({ gameId, presetId, release })), requestedBy);
    return { status: "deleted", releases: preset.releases.length, offered };
  }
  return { status: "refused", error: "catalog_changed" };
}
