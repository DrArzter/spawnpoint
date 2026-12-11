import assert from "node:assert/strict";
import test from "node:test";

import { initialLifecycleRecord } from "../src/domain/lifecycle.ts";
import { readControlPlaneSnapshot, type ControlPlaneSources } from "../src/control-plane/read-model.ts";
import { displayAddress, gameCatalog, type CatalogGame } from "../src/control-plane/catalog.ts";
import { configuredCatalog, recordsFor, withRecords } from "./support/configured-worlds.ts";

const sources: ControlPlaneSources = {
  listHosts: async () => [
    { id: "host-a", name: "Host A", state: "stopped", providerRef: "i-secret", instanceType: "m7i-flex.large", availabilityZone: "eu-central-1a", launchedAt: "2026-08-01T00:00:00.000Z", publicIp: null },
    { id: "host-b", name: "Host B", state: "running", providerRef: "i-secret-2", instanceType: "m7i-flex.large", availabilityZone: "eu-central-1b", launchedAt: "2026-08-02T00:00:00.000Z", publicIp: "203.0.113.10" },
  ],
  readLifecycle: async (serverId) => serverId === "minecraft" ? initialLifecycleRecord("minecraft", 100) : null,
  readReleasePointer: async (worldId) => worldId === "world"
    ? { state: "available", generationId: null, desiredRelease: "1.1", activeRelease: "1.0" }
    : { state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null },
  listRunningOperations: async () => [{ id: "start-1", type: "start", status: "running", startedAt: "2026-08-29T00:00:00.000Z", providerRef: "arn:execution", worldId: null }],
};

test("retains the supplied projection observation timestamp", async () => {
  const observedAt = new Date("2026-08-29T00:58:00.000Z");
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, readObservedAt: async () => observedAt }, configuredCatalog),
    { includeInfrastructure: true, includeDesiredRelease: true },
    undefined,
    () => new Date("2026-08-29T01:00:00.000Z"),
  );

  assert.equal(snapshot.observedAt, observedAt.toISOString());
});

test("builds a multi-host read model without binding stopped worlds to instances", async () => {
  const snapshot = await readControlPlaneSnapshot(withRecords(sources, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true }, undefined, () => new Date("2026-08-29T01:00:00.000Z"));
  assert.equal(snapshot.hosts.length, 2);
  assert.equal(snapshot.games[0]?.worlds[0]?.release.activeRelease, "1.0");
  assert.equal(snapshot.games[0]?.worlds[0]?.release.desiredRelease, "1.1");
  assert.equal(snapshot.games[1]?.lifecycle, null);
  assert.equal(snapshot.operations[0]?.providerRef, "arn:execution");
});

test("redacts infrastructure references and desired releases from coarse status", async () => {
  const snapshot = await readControlPlaneSnapshot(withRecords(sources, configuredCatalog), { includeInfrastructure: false, includeDesiredRelease: false });
  assert.equal("providerRef" in snapshot.hosts[0]!, false);
  assert.equal("instanceType" in snapshot.hosts[0]!, false);
  assert.equal("providerRef" in snapshot.operations[0]!, false);
  assert.equal(snapshot.games[0]?.worlds[0]?.release.activeRelease, "1.0");
  assert.equal(snapshot.games[0]?.worlds[0]?.release.desiredRelease, null);
});

test("each world's address carries its own game's port, and only for callers allowed one", async () => {
  const sources: ControlPlaneSources = {
    listHosts: async () => [],
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
    listPresets: async () => [
      {
        id: "factorio-vanilla", displayName: "Factorio vanilla", gameId: "factorio",
        source: { kind: "github-snapshot" as const, repository: "https://github.com/example/factorio", commit: "1".repeat(40) }, profileDigest: "2".repeat(64),
        buildStatus: "ready", releases: ["1.0"], latestRelease: "1.0",
      },
      {
        id: "zomboid-vanilla", displayName: "Project Zomboid vanilla", gameId: "zomboid",
        source: { kind: "github-snapshot" as const, repository: "https://github.com/example/zomboid", commit: "3".repeat(40) }, profileDigest: "4".repeat(64),
        buildStatus: "ready", releases: ["1.0"], latestRelease: "1.0",
      },
    ],
  };

  const visible = await readControlPlaneSnapshot(withRecords(sources, configuredCatalog), {
    includeInfrastructure: false,
    includeDesiredRelease: false,
    connectionHost: "172.29.23.24",
  });
  const addresses = new Map(
    visible.games.flatMap((game) => game.worlds.map((world) => [world.id, world.connectionAddress])),
  );
  assert.equal(addresses.get("world"), "172.29.23.24", "Minecraft's own port is implied, so the address leaves it out");
  assert.equal(addresses.has("factorio-vanilla"), false, "a reusable preset is not a world until one is created");
  assert.equal(addresses.has("zomboid-vanilla"), false, "a reusable preset is not a world until one is created");
  assert.equal(visible.games.find((game) => game.id === "factorio")?.presets[0]?.id, "factorio-vanilla");
  assert.equal(visible.games.find((game) => game.id === "zomboid")?.presets[0]?.id, "zomboid-vanilla");

  const withheld = await readControlPlaneSnapshot(withRecords(sources, configuredCatalog), {
    includeInfrastructure: false,
    includeDesiredRelease: false,
  });
  for (const game of withheld.games) {
    for (const world of game.worlds) assert.equal(world.connectionAddress, null);
  }
});

test("a public world's address is the instance's current one, and nothing while it is stopped", async () => {
  const publicCatalog = [{
    id: "minecraft",
    code: "MC",
    displayName: "Minecraft",
    connectPort: 25565,
    worlds: [
      { id: "world", displayName: "Main modded", profileId: "main", sessionControl: "v1" as const, connectivity: "raw" as const, placement: "configured" as const },
      { id: "vanilla", displayName: "Vanilla Forge", profileId: "vanilla-forge", sessionControl: "v1" as const, connectivity: "zerotier" as const },
    ],
  }];
  const withHosts = (hosts: Awaited<ReturnType<ControlPlaneSources["listHosts"]>>): ControlPlaneSources => ({
    listHosts: async () => hosts,
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  });
  const options = { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "172.29.23.24" };

  const running = await readControlPlaneSnapshot(withRecords(withHosts([{ id: "h", name: "Host", state: "running", providerRef: "i-1", instanceType: null, availabilityZone: null, launchedAt: null, publicIp: "203.0.113.10" }]), publicCatalog),
    options,
    publicCatalog,
  );
  const addresses = new Map(running.games[0]!.worlds.map((world) => [world.id, world.connectionAddress]));
  assert.equal(addresses.get("world"), "203.0.113.10:25565", "a public world publishes the address the instance holds");
  assert.equal(addresses.get("vanilla"), "172.29.23.24:25565", "an overlay world beside it is unaffected");

  const stopped = await readControlPlaneSnapshot(withRecords(withHosts([{ id: "h", name: "Host", state: "stopped", providerRef: "i-1", instanceType: null, availabilityZone: null, launchedAt: null, publicIp: null }]), publicCatalog),
    options,
    publicCatalog,
  );
  const whenStopped = new Map(stopped.games[0]!.worlds.map((world) => [world.id, world.connectionAddress]));
  assert.equal(whenStopped.get("world"), null, "an ephemeral address does not exist between sessions, so none is shown");
  assert.equal(whenStopped.get("vanilla"), "172.29.23.24:25565", "the overlay address is stable and still shown");
});

test("a fleet world never borrows another running host's public address", async () => {
  const fleetCatalog = [{
    id: "factorio", code: "FA", displayName: "Factorio", connectPort: 34197,
    worlds: [{ id: "factory", displayName: "Factory", profileId: "vanilla", sessionControl: "v1" as const, connectivity: "raw" as const, placement: "fleet" as const }],
  }];
  const snapshot = await readControlPlaneSnapshot(withRecords({
    listHosts: async () => [{ id: "configured", name: "Persistent host", state: "running", providerRef: "i-1", instanceType: null, availabilityZone: null, launchedAt: null, publicIp: "203.0.113.10", provenance: "configured" }],
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  }, fleetCatalog), { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "172.29.23.24" }, fleetCatalog);
  assert.equal(snapshot.games[0]?.worlds[0]?.connectionAddress, null);
});

test("a configured world never borrows a launched host's public address", async () => {
  const configuredCatalog = [{
    id: "minecraft", code: "MC", displayName: "Minecraft", connectPort: 25565,
    worlds: [{ id: "world", displayName: "Main modded", profileId: "main", sessionControl: "v1" as const, connectivity: "raw" as const, placement: "configured" as const }],
  }];
  const snapshot = await readControlPlaneSnapshot(withRecords({
    listHosts: async () => [
      { id: "configured", name: "Persistent host", state: "stopped", providerRef: "i-1", instanceType: null, availabilityZone: null, launchedAt: null, publicIp: null, provenance: "configured" },
      { id: "fleet-1", name: "Fleet host", state: "running", providerRef: "i-2", instanceType: null, availabilityZone: null, launchedAt: null, publicIp: "198.51.100.7", provenance: "launched" },
    ],
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  }, configuredCatalog), { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "172.29.23.24" }, configuredCatalog);
  assert.equal(snapshot.games[0]?.worlds[0]?.connectionAddress, null);
});

test("two fleet worlds of one game run at once, each with its own session and its own address", async () => {
  const { acquireLease, beginSession, markSessionReady } = await import("../src/domain/lifecycle.ts");
  const ready = (serverId: string, worldId: string, address: string) => {
    const lease = acquireLease(initialLifecycleRecord(serverId, 100), "op", 100, 300);
    return markSessionReady(beginSession(lease.record, lease.ownership, `session-${worldId}`, worldId, 101), lease.ownership, `session-${worldId}`, 102, address);
  };
  const fleetCatalog = [{
    id: "minecraft", code: "MC", displayName: "Minecraft", connectPort: 25565,
    worlds: [
      { id: "rostik", displayName: "Rostik", profileId: "industrial", sessionControl: "v1" as const, connectivity: "route53" as const, placement: "fleet" as const },
      { id: "magic", displayName: "Magic", profileId: "magic", sessionControl: "v1" as const, connectivity: "route53" as const, placement: "fleet" as const },
      { id: "spare", displayName: "Spare", profileId: "vanilla", sessionControl: "v1" as const, connectivity: "route53" as const, placement: "fleet" as const },
    ],
  }];
  const records: Record<string, ReturnType<typeof ready>> = {
    "world#rostik": ready("world#rostik", "rostik", "rostik.games.example:25565"),
    "world#magic": ready("world#magic", "magic", "magic.games.example:25565"),
  };
  const asked: string[] = [];
  const snapshot = await readControlPlaneSnapshot(withRecords({
    listHosts: async () => [],
    listRunningOperations: async () => [],
    readLifecycle: async (serverId) => { asked.push(serverId); return records[serverId] ?? null; },
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  }, fleetCatalog), { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "172.29.23.24" }, fleetCatalog);
  const worlds = new Map(snapshot.games[0]!.worlds.map((world) => [world.id, world]));
  assert.deepEqual(asked.sort(), ["minecraft", "world#magic", "world#rostik", "world#spare"]);
  assert.equal(worlds.get("rostik")?.session?.observedState, "ready");
  assert.equal(worlds.get("rostik")?.session?.readyAtEpochSeconds, 102, "a session says when it became ready");
  assert.equal(worlds.get("rostik")?.session?.serverId, "world#rostik");
  assert.equal(worlds.get("magic")?.session?.activeSessionId, "session-magic");
  assert.equal(worlds.get("spare")?.session, null);
  assert.equal(worlds.get("rostik")?.connectionAddress, "rostik.games.example:25565");
  assert.equal(worlds.get("magic")?.connectionAddress, "magic.games.example:25565");
  assert.equal(snapshot.games[0]?.lifecycle, null, "the game's own record holds neither");
  const session = worlds.get("rostik")?.session as Record<string, unknown>;
  assert.equal("lease" in session || "fencingToken" in session, false, "a viewer never reads the lease or the fence");
});

test("a ready session's address is the one the host reported, port and all; a stopped world's is composed", async () => {
  const { acquireLease, beginSession, markSessionReady } = await import("../src/domain/lifecycle.ts");
  const acquired = acquireLease(initialLifecycleRecord("minecraft", 100), "op", 100, 300);
  const ready = markSessionReady(beginSession(acquired.record, acquired.ownership, "s1", "vanilla", 101), acquired.ownership, "s1", 102, "172.29.23.24:30010");
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? ready : null }, configuredCatalog),
    { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "172.29.23.24" },
  );
  const addresses = new Map(snapshot.games[0]!.worlds.map((world) => [world.id, world.connectionAddress]));
  assert.equal(addresses.get("vanilla"), "172.29.23.24:30010", "the session on slot one publishes its slot's port");
  assert.equal(addresses.get("world"), "172.29.23.24", "a world with no session shows where it would be, without the implied port");
  const withheld = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? ready : null }, configuredCatalog),
    { includeInfrastructure: false, includeDesiredRelease: false },
  );
  assert.equal(withheld.games[0]!.worlds.find((world) => world.id === "vanilla")?.connectionAddress, null, "a caller who may not read an address reads none, observed or not");
});

test("each game carries its settings, and each world with a record what it sets (ADR-0064)", async () => {
  const { newWorldRecord, withGameSettings } = await import("../src/control-plane/world-registry.ts");
  const preset = {
    id: "industrial", displayName: "Industrial", gameId: "minecraft",
    source: { kind: "github-snapshot" as const, repository: "https://github.com/DrArzter/config", commit: "a".repeat(40) }, profileDigest: "b".repeat(64),
    buildStatus: "ready" as const, releases: ["1.2"], latestRelease: "1.2",
  };
  const created = newWorldRecord(preset, { worldId: "minecraft-rostik-1a2b3c4d", displayName: "Rostik", release: "1.2" }, "12345678-1234-1234-1234-1234567890ab", "2026-10-09T10:00:00.000Z");
  const set = withGameSettings(created, { values: { max_players: 8 }, updatedAt: "2026-10-09T11:00:00.000Z", updatedBy: { identityId: "identity-owner", displayName: "DrArzter" } });
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, listPresets: async () => [preset], listWorldRecords: async () => [set] }, configuredCatalog), { includeInfrastructure: false, includeDesiredRelease: false });
  const minecraft = snapshot.games.find((game) => game.id === "minecraft")!;
  assert.ok(minecraft.settings.some((setting) => setting.id === "max_players"));
  assert.equal("env" in minecraft.settings[0]!, false, "the host's variable names stay on the host");
  assert.deepEqual(snapshot.games.find((game) => game.id === "factorio")?.settings, []);
  assert.equal(minecraft.whitelist, true, "Minecraft keeps a whitelist a record can hold (ADR-0066)");
  assert.equal(snapshot.games.find((game) => game.id === "factorio")?.whitelist, false);
  const worlds = new Map(minecraft.worlds.map((world) => [world.id, world]));
  assert.deepEqual(worlds.get("minecraft-rostik-1a2b3c4d")?.gameSettings, { values: { max_players: 8 }, updatedAt: "2026-10-09T11:00:00.000Z" });
  assert.deepEqual(worlds.get("vanilla")?.gameSettings, { values: {}, updatedAt: null }, "every world is a record, and one that sets nothing reads the defaults");
});

test("an operation's expected time reaches the snapshot, also for a coarse viewer", async () => {
  const withEta: ControlPlaneSources = {
    ...sources,
    listRunningOperations: async () => [
      { id: "start-1", type: "start", status: "running", startedAt: "2026-08-29T00:00:00.000Z", providerRef: "arn:execution", worldId: "w1", expectedSeconds: 100, expectedSamples: 6 },
      { id: "stop-1", type: "stop", status: "running", startedAt: "2026-08-29T00:00:00.000Z", providerRef: "arn:execution-2", worldId: "w1" },
    ],
  };
  const coarse = await readControlPlaneSnapshot(withRecords(withEta, configuredCatalog), { includeInfrastructure: false, includeDesiredRelease: false });
  assert.equal(coarse.operations[0]?.expectedSeconds, 100);
  assert.equal(coarse.operations[0]?.expectedSamples, 6);
  assert.equal("expectedSeconds" in coarse.operations[1]!, false);
});

test("a DNS world shows its fixed name while stopped, and an address keeps a port other than the game's own", async () => {
  const sources: ControlPlaneSources = {
    listHosts: async () => [],
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  };
  const catalog: CatalogGame[] = [{
    id: "minecraft", code: "MC", displayName: "Minecraft", connectPort: 25565, portImplied: true,
    worlds: [{ id: "minecraft-dns-1a2b3c4d", displayName: "Dns", profileId: "main", sessionControl: "v2", connectivity: "route53", placement: "fleet" } as never],
  }];
  const stopped = await readControlPlaneSnapshot(withRecords(sources, catalog), { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: "unused", dnsSuffix: "games.example" }, catalog);
  assert.equal(stopped.games[0]!.worlds[0]!.connectionAddress, "minecraft-dns-1a2b3c4d.games.example", "the record's name is known while the world is stopped");
  const withheld = await readControlPlaneSnapshot(withRecords(sources, catalog), { includeInfrastructure: false, includeDesiredRelease: false, connectionHost: null, dnsSuffix: "games.example" }, catalog);
  assert.equal(withheld.games[0]!.worlds[0]!.connectionAddress, null, "a caller who may not read an address reads none");
  assert.equal(displayAddress("minecraft-dns-1a2b3c4d.games.example:25565", "minecraft-dns-1a2b3c4d", catalog), "minecraft-dns-1a2b3c4d.games.example");
  assert.equal(displayAddress("minecraft-dns-1a2b3c4d.games.example:30010", "minecraft-dns-1a2b3c4d", catalog), "minecraft-dns-1a2b3c4d.games.example:30010", "a slot's own port stays");
});

test("a game's session record reaches viewers without its lease or fence", async () => {
  const record = { ...initialLifecycleRecord("minecraft", 100), lease: { ownerOperationId: "op", fencingToken: 7, expiresAtEpochSeconds: 200 } };
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? record : null }, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true });
  const lifecycle = snapshot.games[0]?.lifecycle;
  assert.equal(lifecycle?.serverId, "minecraft");
  assert.equal(lifecycle?.observedState, "stopped");
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /fencingToken|"lease"/, "the lease and the fence never leave the API");
});

test("a player reading says until when it is current: one missed probe and the longest probe wait", async () => {
  const idle = { watchdogExecutionId: "arn:watchdog", consecutiveEmpty: 0, lastObservationId: "cmd-1", playersOnline: 1, lastObservedAtEpochSeconds: 1_000 };
  const record = { ...initialLifecycleRecord("minecraft", 100), observedState: "ready" as const, idle };
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? record : null }, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true });
  const view = snapshot.games[0]?.lifecycle?.idle;
  assert.equal(view?.playersOnline, 1);
  assert.equal(view?.freshUntilEpochSeconds, 1_000 + 2 * 900 + 10 * 30);
  const unread = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async () => ({ ...record, idle: { ...idle, lastObservedAtEpochSeconds: null } }) }, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true });
  assert.equal(unread.games[0]?.lifecycle?.idle?.freshUntilEpochSeconds, null);
});

test("a player reading carries the contract's fields and not the watchdog's own ids", async () => {
  const idle = { watchdogExecutionId: "arn:watchdog", consecutiveEmpty: 2, lastObservationId: "cmd-1", playersOnline: 0, lastObservedAtEpochSeconds: 1_000 };
  const record = { ...initialLifecycleRecord("minecraft", 100), observedState: "ready" as const, idle };
  const snapshot = await readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? record : null }, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true });
  assert.deepEqual(Object.keys(snapshot.games[0]?.lifecycle?.idle ?? {}).sort(), ["consecutiveEmpty", "freshUntilEpochSeconds", "lastObservedAtEpochSeconds", "playersOnline"]);
});

// ADR-0111: the panel shows a failed stop with its reason, never the operation id.
test("a failed stop reaches viewers with its reason and time while the session is still stopping", async () => {
  const stopFailure = { operationId: "stop-op", reason: "save_failed" as const, atEpochSeconds: 150 };
  const stopping = { ...initialLifecycleRecord("minecraft", 100), desiredState: "stopped" as const, observedState: "stopping" as const, activeSessionId: "s1", activeWorldId: "world", stopFailure };
  const read = (record: typeof stopping) => readControlPlaneSnapshot(withRecords({ ...sources, readLifecycle: async (serverId) => serverId === "minecraft" ? record : null }, configuredCatalog), { includeInfrastructure: true, includeDesiredRelease: true });
  const snapshot = await read(stopping);
  assert.deepEqual(snapshot.games[0]?.lifecycle?.stopFailure, { reason: "save_failed", atEpochSeconds: 150 });
  assert.doesNotMatch(JSON.stringify(snapshot), /stop-op/);
  const later = await read({ ...stopping, observedState: "ready" as never });
  assert.equal(later.games[0]?.lifecycle?.stopFailure, null, "only a stopping session has a failed stop");
  const none = await read({ ...stopping, stopFailure: undefined as never });
  assert.equal(none.games[0]?.lifecycle?.stopFailure, null);
});

// ADR-0102: each fleet world of a Spot game says how its host is bought; a world with no choice says null.
test("a fleet world's market is its own choice while Spot is on, and null where it has none", async () => {
  const catalog = [{
    id: "minecraft", code: "MC", displayName: "Minecraft", connectPort: 25565,
    worlds: [
      { id: "rostik", displayName: "Rostik", profileId: "industrial", sessionControl: "v1" as const, connectivity: "raw" as const, placement: "fleet" as const },
      { id: "magic", displayName: "Magic", profileId: "magic", sessionControl: "v1" as const, connectivity: "raw" as const, placement: "fleet" as const },
      { id: "home", displayName: "Home", profileId: "vanilla", sessionControl: "v1" as const, connectivity: "zerotier" as const, placement: "configured" as const },
    ],
  }];
  const base = withRecords({
    listHosts: async () => [],
    listRunningOperations: async () => [],
    readLifecycle: async () => null,
    readReleasePointer: async () => ({ state: "unconfigured", generationId: null, desiredRelease: null, activeRelease: null }),
  }, catalog);
  const chosen: ControlPlaneSources = {
    ...base,
    listWorldRecords: async () => (await base.listWorldRecords!()).map((record) => record.worldId === "magic" ? { ...record, onDemand: true as const } : record),
  };
  const markets = async (spotEnabled: boolean) => new Map((await readControlPlaneSnapshot(chosen, { includeInfrastructure: false, includeDesiredRelease: false, spotEnabled }, catalog))
    .games[0]!.worlds.map((world) => [world.id, world.market]));
  assert.deepEqual(Object.fromEntries(await markets(true)), { rostik: "spot", magic: "on-demand", home: null });
  assert.deepEqual(Object.fromEntries(await markets(false)), { rostik: null, magic: null, home: null }, "with Spot off no world has a choice");
});

test("a whitelist manager reads how many names each world keeps; nobody else does, and a world without one says nothing", async () => {
  const kept = recordsFor(configuredCatalog).map((record) => record.worldId === "world"
    ? { ...record, whitelist: { names: ["alex", "steve", "notch"], updatedAt: "2026-08-01T00:00:00.000Z", updatedBy: { identityId: "owner", displayName: "Owner" } } }
    : record);
  const withList = { ...sources, listWorldRecords: async () => kept };
  const manager = await readControlPlaneSnapshot(withList, { includeInfrastructure: false, includeDesiredRelease: false, includeWhitelistCount: true }, configuredCatalog);
  const worlds = new Map(manager.games.flatMap((game) => game.worlds.map((world) => [world.id, world])));
  assert.equal(worlds.get("world")?.whitelistCount, 3);
  assert.equal("whitelistCount" in worlds.get("vanilla")!, false, "a world that keeps no whitelist has no count");
  const viewer = await readControlPlaneSnapshot(withList, { includeInfrastructure: false, includeDesiredRelease: false }, configuredCatalog);
  for (const game of viewer.games) for (const world of game.worlds) assert.equal("whitelistCount" in world, false);
});
