import assert from "node:assert/strict";
import test from "node:test";

import type { HostActionEntry } from "../../contract/hosts.ts";
import type { Identity } from "../src/access/domain.ts";
import type { CatalogGame } from "../src/control-plane/catalog.ts";
import type { ConsoleInvocation } from "../src/control-plane/console.ts";
import { parseHostResult, type HostActionRequest, type HostActionRecords } from "../src/control-plane/host-control.ts";
import type { HostObservation, OperationObservation } from "../src/control-plane/read-model.ts";
import { markReady, newHost, reserve, type HostRecord } from "../src/domain/placement.ts";
import type { ConsoleSession } from "../src/handlers/api/console.ts";
import { hostActionsFeature } from "../src/handlers/api/host-actions.ts";

// Operating a host (ADR-0126) against its ports: no cloud API, no table shape.

const HOST = "i-0123456789abcdef0";
const NOW = new Date("2026-12-18T12:00:00.000Z");
const owner: Identity = { id: "identity-1", displayName: "Owner", roleId: "owner", directGrants: [] };
const catalog: readonly CatalogGame[] = [{
  id: "game-a", code: "GA", displayName: "Game A", connectPort: 1000,
  worlds: [{ id: "world-a", displayName: "World A", profileId: "main", sessionControl: "v1", connectivity: "raw", placement: "fleet" }],
}];
const observed = (state: HostObservation["state"] = "running"): HostObservation => ({
  id: HOST, name: "fleet-1", state, providerRef: HOST, instanceType: "r7i.large", availabilityZone: "eu-central-1a",
  market: "on-demand", launchedAt: null, publicIp: null, provenance: "launched",
});
const placed = (): HostRecord => reserve(
  markReady(newHost(HOST, { instanceType: "r7i.large", memoryMiB: 16384, vcpu: 2 }, 1_789_000_000, "launched"), 1_789_000_001),
  { sessionId: "session-1", worldId: "world-a", footprint: { memoryMiB: 2048, cores: 0.5 }, policy: "cold" }, 1_789_000_002,
);

function fakes(options: Readonly<{
  hosts?: readonly HostObservation[];
  operations?: readonly OperationObservation[];
  record?: HostRecord | null;
  session?: ConsoleSession;
  answers?: readonly ConsoleInvocation[];
  link?: string | null;
}> = {}) {
  const sent: { hostId: string; request: HostActionRequest }[] = [];
  const stored: { entry: HostActionEntry; diagnosticsKey: string | null }[] = [];
  const queue = [...(options.answers ?? [])];
  let record = options.record === undefined ? placed() : options.record;
  let revision = 1;
  const records: HostActionRecords = {
    append: async (entry, _hostId, extra) => { stored.unshift({ entry, diagnosticsKey: extra.diagnosticsKey }); },
    recent: async () => stored.map((item) => item.entry),
    settle: async (_hostId, entry, settled) => {
      const at = stored.findIndex((item) => item.entry.id === entry.id);
      stored[at] = { ...stored[at]!, entry: { ...entry, status: settled.status, result: settled.result } };
    },
  };
  const feature = hostActionsFeature({
    sources: { listHosts: async () => options.hosts ?? [observed()], listRunningOperations: async () => options.operations ?? [] },
    catalog: async () => catalog,
    session: async () => options.session ?? { kind: "ready", sessionId: "session-1", target: { hostId: HOST, worldId: "world-a", slot: "0" } },
    gateway: {
      send: async (hostId, request) => { sent.push({ hostId, request }); return `command-${sent.length}`; },
      read: async () => queue.shift() ?? { status: "InProgress", responseCode: null, output: "", error: "" },
    },
    records,
    hostRecords: {
      read: async () => (record === null ? null : { revision, record }),
      compareAndSet: async (_hostId, expected, next) => {
        if (expected !== revision) return false;
        record = next;
        revision += 1;
        return true;
      },
    },
    links: { link: async () => (options.link === undefined ? "https://example.test/archive" : options.link) },
    now: () => NOW,
  });
  return { feature, sent, stored, record: () => record };
}

const json = (response: { body: string }) => JSON.parse(response.body) as Record<string, unknown>;
const body = (value: unknown) => JSON.stringify(value);

test("an action goes to the host through the fixed document and is recorded as pending", async () => {
  const { feature, sent, stored } = fakes();
  const response = await feature.runHostAction(owner, HOST, body({ action: "report" }), { clientId: "client-1", name: "Agent" });
  assert.equal(response.statusCode, 202);
  assert.deepEqual(sent, [{ hostId: HOST, request: { action: "report", worldId: "", slot: "", diagnosticsKey: "" } }]);
  assert.deepEqual(stored[0]!.entry, {
    id: "command-1", at: NOW.toISOString(), identityId: "identity-1", displayName: "Owner", agent: "Agent",
    action: "report", worldId: null, status: "pending", result: null, error: null,
  });
});

test("a restart names the world's slot, and only for a world ready on this host", async () => {
  const { feature, sent } = fakes();
  assert.equal((await feature.runHostAction(owner, HOST, body({ action: "restart-game", gameId: "game-a", worldId: "world-a" }))).statusCode, 202);
  assert.deepEqual(sent[0]!.request, { action: "restart-game", worldId: "world-a", slot: "0", diagnosticsKey: "" });
  for (const [session, payload, status, error] of [
    [undefined, { action: "restart-game", gameId: "game-a" }, 400, "invalid_host_action"],
    [undefined, { action: "restart-game", gameId: "game-a", worldId: "world-b" }, 404, "unknown_world"],
    [{ kind: "not_ready" }, { action: "restart-game", gameId: "game-a", worldId: "world-a" }, 409, "session_not_ready"],
    [{ kind: "ready", sessionId: "s", target: { hostId: "i-0fedcba9876543210", worldId: "world-a", slot: "1" } },
      { action: "restart-game", gameId: "game-a", worldId: "world-a" }, 409, "world_not_on_host"],
  ] as const) {
    const other = fakes(session === undefined ? {} : { session });
    const response = await other.feature.runHostAction(owner, HOST, body(payload));
    assert.deepEqual([response.statusCode, json(response).error], [status, error], JSON.stringify(payload));
    assert.equal(other.sent.length, 0);
  }
});

test("nothing is sent to a host that is unknown, not running, busy, or asked for something outside the set", async () => {
  const busy: OperationObservation = { id: "op", type: "start", status: "running", startedAt: NOW.toISOString(), providerRef: "arn", worldId: "world-a" };
  const elsewhere: OperationObservation = { ...busy, worldId: "world-z" };
  for (const [options, payload, status, error] of [
    [{}, { action: "reboot" }, 400, "invalid_host_action"],
    [{ hosts: [] }, { action: "report" }, 404, "unknown_host"],
    [{ hosts: [observed("stopped")] }, { action: "report" }, 409, "host_not_running"],
    [{ operations: [busy] }, { action: "free-disk" }, 409, "operation_in_progress"],
  ] as const) {
    const { feature, sent } = fakes(options);
    const response = await feature.runHostAction(owner, HOST, body(payload));
    assert.deepEqual([response.statusCode, json(response).error], [status, error], JSON.stringify(payload));
    assert.equal(sent.length, 0);
  }
  // A launched host waits only for the worlds it holds.
  assert.equal((await fakes({ operations: [elsewhere] }).feature.runHostAction(owner, HOST, body({ action: "report" }))).statusCode, 202);
});

test("diagnostics stay in the panel, upload under the host's own prefix, and give a link once done", async () => {
  const agentCall = fakes();
  const refused = await agentCall.feature.runHostAction(owner, HOST, body({ action: "diagnostics" }), { clientId: "c", name: "Agent" });
  assert.deepEqual([refused.statusCode, json(refused).error], [403, "diagnostics_in_panel_only"]);
  assert.equal(agentCall.sent.length, 0);

  const { feature, sent } = fakes({ answers: [{
    status: "Success", responseCode: 0, error: "",
    output: `action=diagnostics\nresult=uploaded\nkey=diagnostics/${HOST}/20261218T120000-abcd1234.tar.gz\nbytes=10\n`,
  }] });
  await feature.runHostAction(owner, HOST, body({ action: "diagnostics" }));
  assert.match(sent[0]!.request.diagnosticsKey, new RegExp(`^diagnostics/${HOST}/20261218T120000-[0-9a-f]{8}\\.tar\\.gz$`));
  const link = await feature.diagnosticsLink(HOST, "command-1");
  assert.equal(link.statusCode, 200);
  assert.deepEqual(json(link), { url: "https://example.test/archive", expiresAt: "2026-12-18T12:15:00.000Z" });
  assert.deepEqual(json(await feature.diagnosticsLink(HOST, "command-9")).error, "unknown_host_action");
});

test("the host page reads the record and settles answers from the host", async () => {
  const { feature } = fakes({ answers: [{ status: "Success", responseCode: 0, error: "", output: "action=report\nresult=reported\nuptime_seconds=5\nnoise line\n" }] });
  await feature.runHostAction(owner, HOST, body({ action: "report" }));
  const response = await feature.readHost(HOST);
  assert.equal(response.statusCode, 200);
  const detail = json(response);
  assert.equal(detail.closedSince, null);
  assert.deepEqual(detail.reservations, [{ worldId: "world-a", slot: 0, sessionId: "session-1" }]);
  const [entry] = detail.entries as HostActionEntry[];
  assert.equal(entry!.status, "succeeded");
  assert.deepEqual(entry!.result, { action: "report", result: "reported", uptime_seconds: "5" });
  assert.equal((await fakes({ hosts: [] }).feature.readHost(HOST)).statusCode, 404);
});

test("closing writes the record with its revision and sends nothing; a host without a record cannot be closed", async () => {
  const { feature, sent, record } = fakes();
  assert.equal((await feature.setHostClosed(HOST, body({ closed: true }))).statusCode, 200);
  assert.equal(record()!.closedSinceEpochSeconds, Math.floor(NOW.getTime() / 1000));
  assert.equal(json(await feature.readHost(HOST)).closedSince, NOW.toISOString());
  assert.equal((await feature.setHostClosed(HOST, body({ closed: false }))).statusCode, 200);
  assert.equal(record()!.closedSinceEpochSeconds, null);
  assert.equal(sent.length, 0);
  const none = fakes({ record: null });
  assert.deepEqual(json(await none.feature.setHostClosed(HOST, body({ closed: true }))).error, "host_not_placed");
  assert.deepEqual(json(await feature.setHostClosed(HOST, body({ closed: "yes" }))).error, "invalid_host_action");
});

test("a host's answer is read as key=value lines, the first of each key kept", () => {
  assert.deepEqual(parseHostResult("a=1\nB=2\nnot a line\na=3\nlist=[{\"x\":1}]\n"), { a: "1", list: "[{\"x\":1}]" });
});
