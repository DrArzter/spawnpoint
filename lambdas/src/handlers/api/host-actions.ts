import { randomUUID } from "node:crypto";

import type { Host } from "../../../../contract/control-plane.ts";
import type { HostActionEntry, HostDetail } from "../../../../contract/hosts.ts";
import { type Identity } from "../../access/domain.ts";
import { type CatalogGame } from "../../control-plane/catalog.ts";
import {
  DIAGNOSTICS_LINK_SECONDS, diagnosticsKey, hostActionRefusal, hostActionResult, isHostAction,
  type DiagnosticsLinks, type HostActionRecords, type HostGateway, type HostRecords,
} from "../../control-plane/host-control.ts";
import { type ControlPlaneSources, type HostObservation } from "../../control-plane/read-model.ts";
import { type WorldPlacement } from "../../control-plane/world-session.ts";
import { isClosed, setClosed } from "../../domain/placement.ts";
import { type ConsoleAgent, type ConsoleSession } from "./console.ts";
import { errorResponse, parseJsonObject, response, type Response } from "./http.ts";

// --- Operating a host from the panel (ADR-0126) ---------------------------------
// An action is sent and recorded at once; its result is collected when the
// host is next read, so no request waits on a host.

const HISTORY_LIMIT = 30;
const MAX_WRITE_ATTEMPTS = 3;
const INSTANCE_ID = /^i-[0-9a-f]{8,32}$/;

/** What operating a host needs, injected so that it depends on no cloud API. */
export type HostActionsDependencies = Readonly<{
  sources: Pick<ControlPlaneSources, "listHosts" | "listRunningOperations">;
  catalog: () => Promise<readonly CatalogGame[]>;
  session: (gameId: string, worldId: string, placement: WorldPlacement) => Promise<ConsoleSession>;
  gateway: HostGateway;
  records: HostActionRecords;
  hostRecords: HostRecords;
  links: DiagnosticsLinks;
  now: () => Date;
}>;

function hostView(host: HostObservation): Host {
  return {
    id: host.id, name: host.name, state: host.state, provenance: host.provenance ?? "configured",
    providerRef: host.providerRef, instanceType: host.instanceType, availabilityZone: host.availabilityZone,
    market: host.market ?? null, launchedAt: host.launchedAt,
  };
}

export function hostActionsFeature(dependencies: HostActionsDependencies) {
  const { sources, catalog, session, gateway, records, hostRecords, links, now } = dependencies;

  async function entries(hostId: string): Promise<readonly HostActionEntry[]> {
    const recent = await records.recent(hostId, HISTORY_LIMIT);
    return Promise.all(recent.map(async (entry) => {
      if (entry.status !== "pending" || entry.id === "") return entry;
      const settled = hostActionResult(await gateway.read(entry.id, hostId));
      if (settled.status === "pending") return entry;
      await records.settle(hostId, entry, settled);
      return { ...entry, status: settled.status, result: settled.result, error: settled.status === "succeeded" ? null : settled.output };
    }));
  }

  async function findHost(hostId: string): Promise<HostObservation | null> {
    return (await sources.listHosts()).find((host) => host.providerRef === hostId) ?? null;
  }

  return {
    /** The host page: what the records hold and the recent actions (ADR-0126). */
    async readHost(hostId: string): Promise<Response> {
      if (!INSTANCE_ID.test(hostId)) return errorResponse(400, "invalid_instance_id");
      const [host, stored] = await Promise.all([findHost(hostId), hostRecords.read(hostId)]);
      if (host === null) return errorResponse(404, "unknown_host");
      const record = stored?.record ?? null;
      const detail: HostDetail = {
        host: hostView(host),
        closedSince: record !== null && isClosed(record) ? new Date(record.closedSinceEpochSeconds! * 1000).toISOString() : null,
        reservations: record === null ? null : record.reservations.map(({ worldId, slot, sessionId }) => ({ worldId, slot, sessionId })),
        entries: await entries(hostId),
      };
      return response(200, detail);
    },

    /** Send one fixed action to the host, recorded against the person (ADR-0126). */
    async runHostAction(identity: Identity, hostId: string, body: string | undefined, agent: ConsoleAgent | null = null): Promise<Response> {
      if (!INSTANCE_ID.test(hostId)) return errorResponse(400, "invalid_instance_id");
      const parsed = parseJsonObject({ body });
      if (!isHostAction(parsed.action)) return errorResponse(400, "invalid_host_action");
      const action = parsed.action;
      // The archive holds logs that name players and their addresses: it stays in the panel.
      if (action === "diagnostics" && agent !== null) return errorResponse(403, "diagnostics_in_panel_only");

      const [hosts, stored, operations] = await Promise.all([sources.listHosts(), hostRecords.read(hostId), sources.listRunningOperations()]);
      const refusal = hostActionRefusal(hostId, hosts, stored?.record ?? null, operations);
      if (refusal !== null) return errorResponse(refusal === "unknown_host" ? 404 : 409, refusal);

      let worldId: string | null = null;
      let slot = "";
      if (action === "restart-game") {
        if (typeof parsed.gameId !== "string" || typeof parsed.worldId !== "string") return errorResponse(400, "invalid_host_action");
        const gameId = parsed.gameId;
        const world = (await catalog()).find((game) => game.id === gameId)?.worlds.find((candidate) => candidate.id === parsed.worldId);
        if (world === undefined) return errorResponse(404, "unknown_world");
        const found = await session(gameId, world.id, world.placement === "fleet" ? "fleet" : "configured");
        if (found.kind !== "ready") return errorResponse(409, "session_not_ready");
        if (found.target.hostId !== hostId) return errorResponse(409, "world_not_on_host");
        worldId = world.id;
        slot = found.target.slot;
      }

      const at = now();
      const key = action === "diagnostics" ? diagnosticsKey(hostId, at, randomUUID().slice(0, 8)) : null;
      const commandId = await gateway.send(hostId, { action, worldId: worldId ?? "", slot, diagnosticsKey: key ?? "" });
      const entry: HostActionEntry = {
        id: commandId, at: at.toISOString(), identityId: identity.id, displayName: identity.displayName,
        agent: agent?.name ?? null, action, worldId, status: "pending", result: null, error: null,
      };
      await records.append(entry, hostId, { agentClientId: agent?.clientId ?? null, diagnosticsKey: key });
      return response(202, { entry });
    },

    /** Close the host to new sessions, or open it again; it sends nothing to the host (ADR-0126). */
    async setHostClosed(hostId: string, body: string | undefined): Promise<Response> {
      if (!INSTANCE_ID.test(hostId)) return errorResponse(400, "invalid_instance_id");
      const parsed = parseJsonObject({ body });
      if (typeof parsed.closed !== "boolean") return errorResponse(400, "invalid_host_action");
      for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
        const current = await hostRecords.read(hostId);
        if (current === null) return errorResponse(409, "host_not_placed");
        const next = setClosed(current.record, parsed.closed, Math.floor(now().getTime() / 1000));
        if (next === current.record || await hostRecords.compareAndSet(hostId, current.revision, next)) {
          return response(200, { closed: parsed.closed });
        }
      }
      return errorResponse(409, "operation_in_progress");
    },

    /** A fifteen-minute link to a diagnostics archive the host uploaded. */
    async diagnosticsLink(hostId: string, actionId: string): Promise<Response> {
      if (!INSTANCE_ID.test(hostId)) return errorResponse(400, "invalid_instance_id");
      const entry = (await entries(hostId)).find((candidate) => candidate.id === actionId);
      if (entry === undefined || entry.action !== "diagnostics") return errorResponse(404, "unknown_host_action");
      const key = entry.result?.key;
      if (entry.status !== "succeeded" || key === undefined || !key.startsWith(`diagnostics/${hostId}/`)) return errorResponse(409, "diagnostics_not_ready");
      const url = await links.link(key, DIAGNOSTICS_LINK_SECONDS);
      if (url === null) return errorResponse(409, "diagnostics_not_ready");
      return response(200, { url, expiresAt: new Date(now().getTime() + DIAGNOSTICS_LINK_SECONDS * 1000).toISOString() });
    },
  };
}

export type HostActionsFeature = ReturnType<typeof hostActionsFeature>;
