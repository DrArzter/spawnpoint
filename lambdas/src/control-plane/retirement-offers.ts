import type { ReleaseRef } from "./release-refs.ts";
import { retirementConfirmation, type RetirementRequest } from "./release-retirement.ts";
import type { ReleaseItemState } from "./release-objects.ts";

/*
 * ADR-0119: when a preset leaves the catalog, or the last world of a removed preset is purged, each of its releases
 * is offered to retirement. An offer only asks: retirement keeps its own checks and refuses a release that is in use.
 * A failed offer leaves the release held and live; the reconciler reports it as `orphan_release`.
 */

export type OfferRetirement = (request: RetirementRequest) => Promise<void>;

/** Offers each release on its own; returns how many were queued. */
export async function offerReleases(offer: OfferRetirement, refs: readonly ReleaseRef[], requestedBy: string): Promise<number> {
  let offered = 0;
  for (const ref of refs) {
    try {
      await offer({ ...ref, confirmation: retirementConfirmation(ref), requestedBy }); // NOSONAR one queued call each
      offered += 1;
    } catch (error) {
      console.error("release_retirement_offer_failed", { ...ref, requestedBy, errorName: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return offered;
}

export type RemovedPresetPorts = Readonly<{
  /** True when the game's catalog lists the preset. A catalog that cannot be read throws. */
  presetListed(gameId: string, presetId: string): Promise<boolean>;
  /** Every release of the preset that has a manifest. */
  releasesOf(gameId: string, presetId: string): Promise<readonly string[]>;
  releaseState(gameId: string, presetId: string, release: string): Promise<ReleaseItemState | null>;
  offer: OfferRetirement;
}>;

export type RemovedPresetOffers =
  | Readonly<{ status: "preset_listed" }>
  | Readonly<{ status: "offered"; releases: number; offered: number }>;

/**
 * After a purge: if the world's preset is no longer in the catalog, each of its live releases is offered. The world's
 * holders are gone with it, so a release that no other world holds is retired (decision 5).
 */
export async function offerReleasesOfRemovedPreset(
  ports: RemovedPresetPorts, gameId: string, presetId: string, requestedBy: string,
): Promise<RemovedPresetOffers> {
  if (await ports.presetListed(gameId, presetId)) return { status: "preset_listed" };
  const live: ReleaseRef[] = [];
  for (const release of await ports.releasesOf(gameId, presetId)) {
    // A retired, retiring or building release, or one the table does not know, is not offered.
    if (await ports.releaseState(gameId, presetId, release) === "live") live.push({ gameId, presetId, release }); // NOSONAR one read each
  }
  return { status: "offered", releases: live.length, offered: await offerReleases(ports.offer, live, requestedBy) };
}
