import { type FeatureFlags, type FlagStore } from "./feature-flags.ts";
import { awsFlagChangeRecords } from "./flag-changes-store.ts";
import { flagsFeature } from "./flags.ts";
import { permissionRoute, type Route } from "./routing.ts";

// ADR-0127: the owner switches features off and on from the Settings page.
// These routes are no capability, so no flag can switch them off.
export function flagsRoutes(store: FlagStore | null, flags: FeatureFlags, routed: () => readonly string[]): Readonly<Record<string, Route>> {
  const feature = flagsFeature({ store, flags, routed, changes: awsFlagChangeRecords, now: () => new Date() });
  return {
    "GET /flags": permissionRoute("flags.manage", () => feature.readFlags()),
    "PUT /flags": permissionRoute("flags.manage", (identity, event) => feature.writeFlags(identity, event.body)),
  };
}
