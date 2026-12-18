import { permissionRoute, type Route } from "./routing.ts";
import { deployedHostActions } from "./host-actions-wiring.ts";
import { deployedHosts } from "./hosts-wiring.ts";
import { parameter } from "./http.ts";

export const hostsRoutes: Readonly<Record<string, Route>> = {
  // ADR-0126: a host's page and the fixed actions an owner or operator may take on it.
  "GET /hosts/{instanceId}": permissionRoute("host.read", (_identity, event) =>
    deployedHostActions.readHost(parameter(event, "instanceId")), {
    name: "get_host", title: "Get host", effect: "read", pathNames: { instanceId: "hostId" },
    description: "Read one host shown by get_control_plane: its state, the sessions placed on it, whether it is closed to new worlds, and its recent actions with their results. Name it by hostId.",
  }),
  "POST /hosts/{instanceId}/actions": permissionRoute("host.operate", (identity, event) =>
    deployedHostActions.runHostAction(identity, parameter(event, "instanceId"), event.body, event.agent ?? null), {
    name: "run_host_action", title: "Run host action", effect: "write", consequence: "reversible", pathNames: { instanceId: "hostId" },
    description: "Run one fixed action on a running host, recorded with the person's and this client's names: report (disks, containers, memory), restart-game (save, then restart one world's game in place; name gameId and worldId), or free-disk (remove unused images, evict the download cache). Refused while an operation runs on the host. Read the result with get_host.",
    input: {
      action: { type: "string", enum: ["report", "restart-game", "free-disk"], description: "The action to run" },
      gameId: { type: "string", description: "For restart-game: the world's game" },
      worldId: { type: "string", description: "For restart-game: a world running on this host" },
    },
    required: ["action"],
  }),
  "PUT /hosts/{instanceId}/admission": permissionRoute("host.operate", (_identity, event) =>
    deployedHostActions.setHostClosed(parameter(event, "instanceId"), event.body), {
    name: "set_host_closed", title: "Close or open a host", effect: "write", consequence: "reversible", pathNames: { instanceId: "hostId" },
    description: "Close a host to new worlds, or open it again. The worlds on it keep running and stop as usual; nothing is sent to the host.",
    input: { closed: { type: "boolean", description: "True to close the host to new worlds, false to open it" } },
    required: ["closed"],
  }),
  "POST /hosts/{instanceId}/diagnostics/{actionId}/link": permissionRoute("host.operate", (_identity, event) =>
    deployedHostActions.diagnosticsLink(parameter(event, "instanceId"), parameter(event, "actionId")), {
    name: "get_host_diagnostics_link", title: "Get host diagnostics link", effect: "read", pathNames: { instanceId: "hostId" },
    mcp: { off: "The archive holds logs that name players and their addresses; it stays in the panel." },
    description: "A fifteen-minute link to the archive a diagnostics action uploaded.",
  }),
  "DELETE /hosts/{instanceId}": permissionRoute("host.manage", (identity, event) =>
    deployedHosts.deleteHost(identity, parameter(event, "instanceId"), event.body), {
    name: "delete_host", title: "Delete a persistent host", effect: "write", consequence: "consequential", destructive: true,
    description: "Delete a stopped persistent host on which no world is placed, with its data volumes. Choose whether the data volumes are kept as snapshots first.",
    input: {
      snapshot: { type: "boolean", description: "Keep a snapshot of each data volume before it is deleted" },
    },
    required: ["snapshot"],
  }),
};
