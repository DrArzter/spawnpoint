import type { HostActionEntry, HostActionName } from "../../../contract/hosts.ts";
import hostOutput from "../../../server/scripts/host-output.json" with { type: "json" };
import type { HostRecord } from "../domain/placement.ts";
import { type ConsoleInvocation, invocationResult } from "./console.ts";
import type { HostObservation, OperationObservation } from "./read-model.ts";

// Operating a host from the panel (ADR-0126): the rules, apart from any cloud API.

export const HOST_ACTIONS: readonly HostActionName[] = ["report", "restart-game", "free-disk", "diagnostics"];
export const HOST_ACTION_RECORD_DAYS = 90;
/** How long a diagnostics link works. */
export const DIAGNOSTICS_LINK_SECONDS = 15 * 60;

const UNAVAILABLE: ReadonlySet<number> = new Set(hostOutput.hostAction.unavailable);

/** What the document runs: the action and, for a restart, the world and its slot. */
export type HostActionRequest = Readonly<{
  action: HostActionName;
  worldId: string;
  slot: string;
  diagnosticsKey: string;
}>;

/** The port actions reach a host through: one fixed document (ADR-0126). */
export type HostGateway = Readonly<{
  send: (hostId: string, request: HostActionRequest) => Promise<string>;
  read: (commandId: string, hostId: string) => Promise<ConsoleInvocation>;
}>;

/** A host's action records (ADR-0126). */
export type HostActionRecords = Readonly<{
  append: (entry: HostActionEntry, hostId: string, extra: Readonly<{ agentClientId: string | null; diagnosticsKey: string | null }>) => Promise<void>;
  recent: (hostId: string, limit: number) => Promise<readonly HostActionEntry[]>;
  settle: (hostId: string, entry: HostActionEntry, settled: Readonly<{ status: HostActionEntry["status"]; result: Readonly<Record<string, string>> | null; output: string | null }>) => Promise<void>;
}>;

/** The host records placement keeps (ADR-0054), read and written with their revision. */
export type HostRecords = Readonly<{
  read: (hostId: string) => Promise<Readonly<{ revision: number; record: HostRecord }> | null>;
  compareAndSet: (hostId: string, expectedRevision: number, record: HostRecord) => Promise<boolean>;
}>;

/** A signed link to a diagnostics archive, or null when the object is not there. */
export type DiagnosticsLinks = Readonly<{
  link: (key: string, expiresInSeconds: number) => Promise<string | null>;
}>;

export function isHostAction(value: unknown): value is HostActionName {
  return typeof value === "string" && (HOST_ACTIONS as readonly string[]).includes(value);
}

/** The key the host uploads its diagnostics to; the document admits nothing else. */
export function diagnosticsKey(hostId: string, at: Date, suffix: string): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").slice(0, 15);
  return `diagnostics/${hostId}/${stamp}-${suffix}.tar.gz`;
}

export type HostActionRefusal = "unknown_host" | "host_not_running" | "operation_in_progress";

/**
 * Whether an action may run on the host now. A host that is not running has
 * no agent to answer. An action never races the lifecycle: a launched host
 * waits for the operations of the worlds it holds, and the configured host,
 * which every configured world shares, for any operation.
 */
export function hostActionRefusal(
  hostId: string,
  hosts: readonly HostObservation[],
  record: HostRecord | null,
  operations: readonly OperationObservation[],
): HostActionRefusal | null {
  const host = hosts.find((candidate) => candidate.providerRef === hostId);
  if (host === undefined) return "unknown_host";
  if (host.state !== "running") return "host_not_running";
  if (host.provenance !== "launched") return operations.length > 0 ? "operation_in_progress" : null;
  const held = new Set(record?.reservations.map((reservation) => reservation.worldId) ?? []);
  return operations.some((operation) => operation.worldId === null || held.has(operation.worldId)) ? "operation_in_progress" : null;
}

const KEY = /^[a-z_]{1,32}$/;
const MAX_VALUE = 4000;

/** The host's key=value lines; a line that is not one is left out. */
export function parseHostResult(output: string): Readonly<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const line of output.split("\n")) {
    const at = line.indexOf("=");
    if (at < 1) continue;
    const key = line.slice(0, at);
    if (KEY.test(key) && !Object.hasOwn(result, key)) result[key] = line.slice(at + 1, at + 1 + MAX_VALUE);
  }
  return result;
}

/** What an invocation of the host document says, in the history's words. */
export function hostActionResult(invocation: ConsoleInvocation): Readonly<{ status: HostActionEntry["status"]; result: Readonly<Record<string, string>> | null; output: string | null }> {
  const settled = invocationResult(invocation, UNAVAILABLE);
  if (settled.status === "pending") return { status: "pending", result: null, output: null };
  return { status: settled.status, result: parseHostResult(invocation.output), output: settled.output };
}
