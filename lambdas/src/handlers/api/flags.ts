import { randomUUID } from "node:crypto";

import type { FlagChange, FlagsView } from "../../../../contract/flags.ts";
import { type Identity } from "../../access/domain.ts";
import { type FeatureFlags, type FlagStore } from "./feature-flags.ts";
import { errorResponse, parseJsonObject, parseJsonText, response, type Response } from "./http.ts";

// The owner switches features off and on in the panel (ADR-0127). The page
// writes only `off`; every other key of the stored flags is kept as it is.

const CHANGE_LIMIT = 10;
export const FLAG_CHANGE_RECORD_DAYS = 365;

/** The flag changes, recorded against who made them. */
export type FlagChangeRecords = Readonly<{
  append: (change: FlagChange) => Promise<void>;
  recent: (limit: number) => Promise<readonly FlagChange[]>;
}>;

export type FlagsDependencies = Readonly<{
  /** Null where the deployment keeps no flags parameter. */
  store: FlagStore | null;
  flags: FeatureFlags;
  /** The capabilities this deployment routes, whatever the flags say. */
  routed: () => readonly string[];
  changes: FlagChangeRecords;
  now: () => Date;
}>;

/** The stored flags as an object; text that is not one reads as no flags, as the API reads it (ADR-0107). */
function storedObject(text: string): Record<string, unknown> {
  try {
    const value = parseJsonText(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function offOf(stored: Readonly<Record<string, unknown>>): readonly string[] {
  return Array.isArray(stored.off) ? stored.off.filter((name): name is string => typeof name === "string") : [];
}

export function flagsFeature({ store, flags, routed, changes, now }: FlagsDependencies) {
  return {
    async readFlags(): Promise<Response> {
      if (store === null) return errorResponse(409, "flags_unavailable");
      const [text, recent] = await Promise.all([store.readText(), changes.recent(CHANGE_LIMIT)]);
      const off = new Set(offOf(storedObject(text)));
      const view: FlagsView = { capabilities: routed().map((id) => ({ id, off: off.has(id) })), changes: recent };
      return response(200, view);
    },

    async writeFlags(identity: Identity, body: string | undefined): Promise<Response> {
      const parsed = parseJsonObject({ body });
      if (!Array.isArray(parsed.off) || !parsed.off.every((name) => typeof name === "string")) return errorResponse(400, "unknown_capability");
      if (store === null) return errorResponse(409, "flags_unavailable");
      const known = new Set(routed());
      const next = [...new Set(parsed.off as string[])].sort((a, b) => a.localeCompare(b));
      if (next.some((name) => !known.has(name))) return errorResponse(400, "unknown_capability");

      const stored = storedObject(await store.readText());
      const before = new Set(offOf(stored));
      const turnedOff = next.filter((name) => !before.has(name));
      const turnedOn = [...before].filter((name) => known.has(name) && !next.includes(name)).sort((a, b) => a.localeCompare(b));
      if (turnedOff.length === 0 && turnedOn.length === 0) return response(200, { off: next });

      // A name the deployment does not route stays as the CLI wrote it.
      const kept = [...before].filter((name) => !known.has(name));
      await store.writeText(JSON.stringify({ ...stored, off: [...kept, ...next] }));
      flags.forget?.();
      await changes.append({
        id: randomUUID(), at: now().toISOString(), identityId: identity.id, displayName: identity.displayName, turnedOff, turnedOn,
      });
      return response(200, { off: next });
    },
  };
}
