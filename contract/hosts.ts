// A host as its page reads it, and the actions taken on it (ADR-0126).

import type { ConsoleStatus } from "./console.ts";
import type { Host } from "./control-plane.ts";

export type HostActionName = "report" | "restart-game" | "free-disk" | "diagnostics";

/** One action on a host, as the API answers it. */
export type HostActionEntry = Readonly<{
  id: string;
  at: string;
  identityId: string;
  /** Null once the person who ran the action is deleted (ADR-0071). */
  displayName: string | null;
  /** The MCP client that sent the action for the person; null from the panel. */
  agent: string | null;
  action: HostActionName;
  /** The world a restart names; null for every other action. */
  worldId: string | null;
  status: ConsoleStatus;
  /** What the host reported, key by key; null until it answered. */
  result: Readonly<Record<string, string>> | null;
  /** What the host said when the action did not succeed; null otherwise. */
  error: string | null;
}>;

/** One session placed on the host. */
export type HostReservation = Readonly<{ worldId: string; slot: number; sessionId: string }>;

export type HostDetail = Readonly<{
  host: Host;
  /** Since when the host takes no new session; null while it is open. */
  closedSince: string | null;
  /** Null for a host the placement records do not know, such as a configured host before its first placed session. */
  reservations: readonly HostReservation[] | null;
  entries: readonly HostActionEntry[];
}>;

/** A filesystem the report lists. */
export type HostFilesystem = Readonly<{ mount: string; usedKb: number; sizeKb: number }>;

/** A container the report lists. */
export type HostContainer = Readonly<{ name: string; image: string; state: string; runningFor: string }>;
