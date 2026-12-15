import "./support/browser.ts";

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import * as store from "../src/demo/store.ts";
import { changeWatcher } from "../src/demo/api.ts";
import type { ControlPlaneSnapshot } from "../src/model.ts";
import { configuredHosts, deriveSharedHostSession, worldState } from "../src/session.ts";

// The demo models ADR-0062: a fleet world starts on a host launched for it and
// waits only for its own operations; configured worlds share the one configured
// host, which runs one session at a time. The store keeps one control plane per
// module, so these tests run in order against it.

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-21T12:00:00.000Z") });

const GAME = "minecraft";
const SURVIVAL = "minecraft-survival-12345678";
const VANILLA = "vanilla";
const CREATIVE = "minecraft-creative-5e1c9a07";
const SANDBOX = "minecraft-sandbox-8d41f0b6";
// Seeded running, so the root Home lists several hosts (open item 1).
const HARDCORE = "minecraft-hardcore-3b7e91d2";
const SEEDED_HOSTS = [`host-${HARDCORE}`, "host-factorio-island-6c20f4a8", "host-zomboid-riverside-91d5e3b0"];

function stateOf(snapshot: ControlPlaneSnapshot, worldId: string) {
  const game = snapshot.games.find((item) => item.id === GAME)!;
  return worldState(game, game.worlds.find((item) => item.id === worldId)!, deriveSharedHostSession(snapshot));
}

let skyline = "";

test("the demo deploys fleet worlds by default and seeds one beside the configured worlds", () => {
  const snapshot = store.snapshot();
  assert.equal(snapshot.deployment?.placement, "fleet");
  assert.equal(snapshot.deployment?.launchEnabled, true);
  const worlds = snapshot.games.find((item) => item.id === GAME)!.worlds;
  assert.deepEqual(worlds.filter((item) => item.placement === "fleet").map((item) => item.id), [CREATIVE, SANDBOX, HARDCORE]);
  assert.deepEqual(worlds.filter((item) => item.placement === "configured").map((item) => item.id), [SURVIVAL, VANILLA]);
  assert.equal(stateOf(snapshot, SURVIVAL), "running");
  assert.equal(stateOf(snapshot, CREATIVE), "stopped");
  assert.equal(stateOf(snapshot, HARDCORE), "running");
  assert.deepEqual(snapshot.hosts.filter((host) => host.provenance === "launched").map((host) => [host.id, host.state]), SEEDED_HOSTS.map((id) => [id, "running"]), "three running fleet hosts beside the shared one");
  const sandbox = worlds.find((item) => item.id === SANDBOX)!;
  assert.deepEqual([sandbox.release.activeRelease, sandbox.release.runCount], [null, 0], "a never-started world shows Update release enabled");
});

test("two fleet worlds of a game start one after the other, each on a host of its own", () => {
  skyline = store.createWorld(GAME, "industrial", "Skyline", "1.3", "fleet", "raw", "game").id;

  const first = store.startSession(GAME, CREATIVE);
  const second = store.startSession(GAME, skyline);

  let snapshot = store.snapshot();
  assert.deepEqual(snapshot.operations.map((operation) => [operation.id, operation.worldId]), [[first.operationId, CREATIVE], [second.operationId, skyline]]);
  const launched = snapshot.hosts.filter((host) => host.provenance === "launched" && !SEEDED_HOSTS.includes(host.id));
  assert.deepEqual(launched.map((host) => [host.id, host.state]), [[`host-${CREATIVE}`, "pending"], [`host-${skyline}`, "pending"]]);
  assert.deepEqual(configuredHosts(snapshot).map((host) => [host.id, host.state]), [["host-game", "running"]]);
  assert.equal(stateOf(snapshot, CREATIVE), "starting");
  assert.equal(stateOf(snapshot, skyline), "starting");
  // The configured world keeps its session on the shared host.
  assert.equal(stateOf(snapshot, SURVIVAL), "running");

  mock.timers.tick(7000);
  snapshot = store.snapshot();
  assert.deepEqual(snapshot.operations, []);
  assert.equal(stateOf(snapshot, CREATIVE), "running");
  assert.equal(stateOf(snapshot, skyline), "running");
  assert.ok(snapshot.hosts.filter((host) => host.provenance === "launched").every((host) => host.state === "running" && host.launchedAt !== null));
  assert.notEqual(store.worldMetrics(GAME, skyline, "6h"), null);
  assert.ok(store.worldMetrics(GAME, skyline, "6h")?.series.some((series) => series.id === "memory"), "the demo draws memory beside CPU");
  const running = store.worldMetrics(GAME, skyline, "6h")!;
  assert.ok(running.pendingFrom !== undefined, "a running session's newest slots are not reported yet");
  const memory = running.series.find((series) => series.id === "memory")!.points;
  assert.ok(memory.some((point) => point.interpolated === true), "memory is joined between its 15-minute probes");
  assert.ok(memory.filter((point) => point.interpolated !== true && point.value !== null).length > 1);
  const fleetWorld = snapshot.games.find((item) => item.id === GAME)!.worlds.find((item) => item.id === skyline)!;
  assert.equal(fleetWorld.session?.readyAtEpochSeconds, Date.parse("2026-11-21T12:00:07.000Z") / 1000, "a session says when it became ready");
  assert.throws(() => store.startSession(GAME, CREATIVE), /already running/);
});

test("a fleet world waits only for its own operation", () => {
  store.stopSession(GAME, CREATIVE);
  assert.throws(() => store.startSession(GAME, CREATIVE), /Another control-plane operation/);
  assert.throws(() => store.worldLifecycle(GAME, CREATIVE, "archive"), /Another control-plane operation/);
  // Another fleet world and the configured worlds are not held back by it.
  assert.doesNotThrow(() => store.updateWhitelist(GAME, skyline, ["Steve"]));

  mock.timers.tick(6000);
  const snapshot = store.snapshot();
  assert.equal(stateOf(snapshot, CREATIVE), "stopped");
  assert.deepEqual(snapshot.hosts.map((host) => host.id), ["host-game", ...SEEDED_HOSTS, `host-${skyline}`]);
  // A stopped fleet world keeps its history: an earlier session on one host, a later one on another.
  const history = store.worldMetrics(GAME, CREATIVE, "24h");
  const cpu = history?.series.find((series) => series.id === "cpu")?.points ?? [];
  const runs = cpu.reduce((count, point, index) => count + (point.value !== null && (index === 0 || cpu[index - 1]?.value === null) ? 1 : 0), 0);
  assert.equal(runs, 2, "two sessions with a gap between them");
  assert.equal(history?.pendingFrom, undefined, "nothing runs, so nothing is pending");
  assert.equal(store.worldMetrics(GAME, SURVIVAL, "6h") === null, false, "the configured world still holds its session");
});

test("a configured sibling is refused while another configured world of the game runs", () => {
  assert.throws(() => store.startSession(GAME, VANILLA), /The shared host already runs Minecraft/);

  store.stopSession(GAME, SURVIVAL);
  // The configured world's stop holds its configured siblings, not fleet worlds.
  assert.throws(() => store.startSession(GAME, VANILLA), /Another control-plane operation/);
  assert.doesNotThrow(() => store.startSession(GAME, CREATIVE));

  mock.timers.tick(7000);
  const snapshot = store.snapshot();
  assert.equal(stateOf(snapshot, SURVIVAL), "stopped");
  assert.equal(stateOf(snapshot, CREATIVE), "running");
  assert.equal(configuredHosts(snapshot)[0]?.state, "stopped");
  // With the configured host free, the sibling starts there.
  assert.doesNotThrow(() => store.startSession(GAME, VANILLA));
});

test("archiving a running fleet world stops its session and removes its launched host", () => {
  mock.timers.tick(7000);
  assert.equal(stateOf(store.snapshot(), skyline), "running");

  store.worldLifecycle(GAME, skyline, "archive");
  mock.timers.tick(4000);
  let snapshot = store.snapshot();
  const archived = snapshot.games.find((item) => item.id === GAME)!.worlds.find((item) => item.id === skyline)!;
  assert.equal(archived.materialization, "archived");
  assert.equal(archived.session?.observedState, "stopped");
  assert.equal(archived.session?.activeSessionId, null);
  assert.equal(stateOf(snapshot, skyline), "stopped");
  assert.equal(snapshot.hosts.some((host) => host.id === `host-${skyline}`), false);
  assert.equal(store.worldMetrics(GAME, skyline, "6h"), null);

  // Purge never leaves a launched host behind either.
  store.worldLifecycle(GAME, skyline, "purge");
  mock.timers.tick(4000);
  snapshot = store.snapshot();
  assert.equal(snapshot.games.find((item) => item.id === GAME)!.worlds.some((item) => item.id === skyline), false);
  assert.equal(snapshot.hosts.some((host) => host.id === `host-${skyline}`), false);
});

test("a world with no list of its own shows its running server's, none once stopped, and adding a name keeps those players (ADR-0066)", () => {
  assert.equal(stateOf(store.snapshot(), CREATIVE), "running");
  const read = store.whitelist(GAME, CREATIVE);
  assert.deepEqual(read, { managed: false, names: ["DemoOwner", "Taylor"], updatedAt: null, updatedBy: null });
  store.stopSession(GAME, CREATIVE);
  mock.timers.tick(7000);
  assert.deepEqual(store.whitelist(GAME, CREATIVE), { managed: false, names: [], updatedAt: null, updatedBy: null }, "a stopped world has no server to read");
  const saved = store.updateWhitelist(GAME, CREATIVE, [...read.names, "Casey"]);
  assert.deepEqual(saved.names, ["DemoOwner", "Taylor", "Casey"]);
  assert.equal(store.whitelist(GAME, CREATIVE).managed, true);
});

test("a fleet world's promotion keeps its wipe, names the target as desired, and commits it once the operation ends (ADR-0078)", () => {
  assert.equal(stateOf(store.snapshot(), CREATIVE), "stopped");
  const creative = () => store.snapshot().games.find((item) => item.id === GAME)!.worlds.find((item) => item.id === CREATIVE)!;
  const wipe = creative().release.generationId;
  const from = creative().release.activeRelease!;
  const to = creative().preset!.releases.at(-1)!;
  const older = creative().preset!.releases[0]!;
  assert.throws(() => store.promoteWorld(GAME, CREATIVE, from), /already active/);
  assert.throws(() => store.promoteWorld(GAME, CREATIVE, older), /older than the active one/, "going back is a restore, as in the API");
  assert.throws(() => store.promoteWorld(GAME, SURVIVAL, to), /fleet world/);
  store.promoteWorld(GAME, CREATIVE, to);
  assert.deepEqual([creative().release.desiredRelease, creative().release.activeRelease], [to, from]);
  assert.ok(store.snapshot().operations.some((operation) => operation.type === "promote" && operation.worldId === CREATIVE));
  mock.timers.tick(7000);
  assert.deepEqual([creative().release.desiredRelease, creative().release.activeRelease, creative().release.generationId], [to, to, wipe]);
});

test("the demo names where each mod of a release came from, except for a preset's first release (built before sources)", () => {
  const first = store.releaseMods(GAME, "industrial", "1.1");
  assert.ok(first.mods.every((mod) => mod.source === undefined), "an older release has no source");
  const later = store.releaseMods(GAME, "industrial", "1.3");
  assert.deepEqual([...new Set(later.mods.map((mod) => mod.source))].sort(), ["curseforge", "github", "modrinth"]);
  assert.ok((store.releaseMods(GAME, "industrial", "1.2").clientMods ?? []).every((mod) => mod.source !== undefined));
});

test("the demo pages, searches, filters and sorts a release's mods as the API does", () => {
  const ask = (over: Partial<Parameters<typeof store.releaseModPage>[3]> = {}) => store.releaseModPage(GAME, "industrial", "1.3", { search: "", source: null, sort: "name", order: "asc", page: 1, pageSize: 50, ...over });
  const files = (page: ReturnType<typeof ask>) => page.mods.map((mod) => mod.file);
  const everything = ask();
  assert.deepEqual([everything.all, everything.total, everything.pages, everything.split], [10, 10, 1, true]);
  assert.deepEqual(files(ask({ page: 2, pageSize: 4 })).length, 4);
  assert.deepEqual([ask({ page: 9, pageSize: 4 }).page, ask({ page: 9, pageSize: 4 }).pages], [3, 3], "a page past the end falls back to the last");
  assert.deepEqual(files(ask({ search: "MEKANISM" })), ["Mekanism-1.20.1-10.4.15.75.jar"]);
  assert.ok(ask({ source: "modrinth" }).mods.every((mod) => mod.source === "modrinth"));
  assert.deepEqual(everything.sources.map((entry) => entry.source), ["curseforge", "modrinth", "github"]);
  const bySize = files(ask({ sort: "size", order: "desc" }));
  assert.deepEqual([bySize[0], bySize.at(-1)], ["create-1.20.1-0.5.1.j.jar", "Jade-1.20.1-Forge-11.12.3.jar"]);
  const old = store.releaseModPage(GAME, "industrial", "1.1", { search: "", source: null, sort: "name", order: "asc", page: 1, pageSize: 50 });
  assert.deepEqual([old.sources, old.split], [[], false], "an older release records no source and offers no filter");
});

test("a never-started world switches its release at once, with no operation, and a start commits the release it names (ADR-0078)", () => {
  const created = store.createWorld(GAME, "industrial", "Sandbox", "1.2", "fleet", "raw", "game").id;
  const sandbox = () => store.snapshot().games.find((item) => item.id === GAME)!.worlds.find((item) => item.id === created)!;
  assert.deepEqual([sandbox().release.activeRelease, sandbox().release.runCount, sandbox().release.desiredRelease], [null, 0, "1.2"]);
  assert.throws(() => store.promoteWorld(GAME, created, "1.2"), /already selected/);
  assert.throws(() => store.promoteWorld(GAME, created, "9.9"), /no longer available/);
  const operations = store.snapshot().operations.length;
  assert.deepEqual(store.promoteWorld(GAME, created, "1.1"), { result: "switched" });
  assert.equal(store.snapshot().operations.length, operations, "no workflow runs");
  assert.deepEqual([sandbox().release.activeRelease, sandbox().release.desiredRelease, sandbox().wipes[0]!.originRelease], [null, "1.1", "1.1"]);
  assert.equal(store.backups(GAME, created).entries.length, 0);

  store.startSession(GAME, created);
  assert.throws(() => store.promoteWorld(GAME, created, "1.3"), /Another control-plane operation/);
  mock.timers.tick(7000);
  assert.deepEqual([sandbox().release.activeRelease, sandbox().release.runCount], ["1.1", 1]);
  assert.equal(store.promoteWorld(GAME, created, "1.3").result, "requested", "once it ran, the promotion path applies");
});

test("a world's config files list the release's files and the world's edit, and keep a save, a reset and a stale save honest (ADR-0093)", () => {
  const listed = store.configFiles(GAME, SURVIVAL);
  assert.equal(listed.release, "1.2", "the release the world's next start uses, not the game's newest");
  const claims = listed.files.find((file) => file.path === "config/claims.toml")!;
  assert.equal(claims.source, "world", "the seeded world edit");
  assert.equal(claims.releaseChanged, true);
  assert.equal(listed.files.find((file) => file.path === "config/large.bin")!.editable, false);
  assert.throws(() => store.configFile(GAME, SURVIVAL, "config/large.bin"), { code: "config_file_not_editable" });
  const server = store.configFile(GAME, SURVIVAL, "config/mod/server.toml");
  assert.equal(server.source, "release");
  // A save names the digest it loaded; the next one with that digest is stale.
  const saved = store.saveConfigFile(GAME, SURVIVAL, server.path, `${server.text}# tuned\n`, server.sha256);
  assert.throws(() => store.saveConfigFile(GAME, SURVIVAL, server.path, "other", server.sha256), { code: "config_file_changed" });
  const edited = store.configFiles(GAME, SURVIVAL).files.find((file) => file.path === server.path)!;
  assert.equal(edited.source, "world");
  assert.equal(edited.worldSha256, saved.sha256);
  assert.throws(() => store.resetConfigFile(GAME, SURVIVAL, server.path, "stale"), { code: "config_file_changed" });
  store.resetConfigFile(GAME, SURVIVAL, server.path, saved.sha256);
  assert.equal(store.configFiles(GAME, SURVIVAL).files.find((file) => file.path === server.path)!.source, "release");
  // Saving the release's own text removes the edit; a new file under a root is the world's own.
  const reloaded = store.configFile(GAME, SURVIVAL, claims.path);
  store.saveConfigFile(GAME, SURVIVAL, claims.path, "[claims]\nmax_chunks = 100\nallow_pvp = true\n", reloaded.sha256);
  assert.equal(store.configFiles(GAME, SURVIVAL).files.find((file) => file.path === claims.path)!.source, "release");
  store.saveConfigFile(GAME, SURVIVAL, "config/new.toml", "a = 1\n", null);
  assert.equal(store.configFiles(GAME, SURVIVAL).files.find((file) => file.path === "config/new.toml")!.source, "world_only");
  assert.throws(() => store.saveConfigFile(GAME, SURVIVAL, "elsewhere/new.toml", "a", null), { code: "invalid_config_path" });
});

test("a game with no config rules lists no files in the demo", () => {
  assert.deepEqual(store.configFiles("factorio", "factorio"), { release: null, roots: [], maxBytes: 0, files: [] });
});

test("a running world's log is read on request (ADR-0094)", () => {
  const snapshot = store.snapshot();
  const worlds = snapshot.games.find((item) => item.id === GAME)!.worlds.map((item) => item.id);
  const running = worlds.find((id) => stateOf(snapshot, id) === "running");
  const stopped = worlds.find((id) => stateOf(snapshot, id) === "stopped");
  assert.ok(running && stopped, "the demo keeps a running and a stopped world here");
  assert.throws(() => store.requestWorldLog(GAME, stopped), { code: "session_not_ready" });
  const read = store.requestWorldLog(GAME, running);
  assert.deepEqual([read.status, read.lines], ["pending", null]);
  assert.equal(store.worldLog(GAME, running, read.id).id, read.id);
  assert.throws(() => store.worldLog(GAME, stopped, read.id), { code: "unknown_log_read" }, "a read belongs to its world");
});

test("the demo's assistant reads, proposes a start, and runs it only once the Owner applies it (ADR-0096)", () => {
  const started = store.startConversation("haiku", "Start a stopped world");
  assert.deepEqual([started.status, started.entries.map((entry) => entry.kind)], ["working", ["owner"]]);
  assert.deepEqual(store.listConversations().map((item) => item.id), [started.id]);
  assert.throws(() => store.sendMessage(started.id, "haiku", "and?"), { code: "conversation_busy" });
  assert.throws(() => store.decideProposal(started.id, "nope", "apply"), { code: "unknown_proposal" });
  assert.throws(() => store.conversation("missing"), { code: "unknown_conversation" });
});

test("the demo hands out a copy, so the panel sees a change only when it reads again", () => {
  const first = store.snapshot();
  const again = store.snapshot();
  assert.notEqual(first, again);
  assert.deepEqual(first, again);
  (first.operations as unknown[]).push({ id: "local" });
  assert.equal(store.snapshot().operations.some((operation) => operation.id === "local"), false);
});

test("the demo's socket says something only when the store changed", () => {
  let value = "a";
  let messages = 0;
  const watch = changeWatcher(() => value, () => { messages += 1; });
  watch();
  watch();
  assert.equal(messages, 0, "nothing changed");
  value = "b";
  watch();
  watch();
  assert.equal(messages, 1);
});

test("a console preset is listed at once, unbuilt, with the console as its source", () => {
  const versions = store.gameVersions(GAME, "version", {});
  assert.equal(versions.latest, versions.versions[0]?.id);
  const created = store.createPreset(GAME, { id: "console-vanilla", displayName: "Console vanilla", spec: { version: versions.latest } });
  const preset = store.snapshot().games.find((item) => item.id === GAME)!.presets.find((item) => item.id === "console-vanilla")!;
  assert.equal(preset.buildStatus, "unbuilt");
  assert.deepEqual(preset.source, { kind: "panel", revision: created.revision });
  assert.throws(() => store.createPreset(GAME, { id: "console-vanilla", displayName: "Again", spec: { version: versions.latest } }), /already exists/);
  assert.throws(() => store.createPreset(GAME, { id: "other", displayName: "Other", spec: { version: "0.1" } }), /not valid/);
  // Zomboid's builds are declared on its schema (ADR-0118 section 7); its image publishes none.
  assert.deepEqual(store.gameVersions("zomboid", "version", {}).versions, [{ id: "42", releasedAt: null }]);
  // Factorio's form is its version alone, from the image tags.
  const factorio = store.gameVersions("factorio", "version", {});
  store.createPreset("factorio", { id: "console-factorio", displayName: "Factorio", spec: { version: factorio.latest } });
  assert.throws(() => store.createPreset("factorio", { id: "bad-factorio", displayName: "Bad", spec: { version: "1.21.4" } }), /not valid/);
  // A loader's list is read with the loader and the game version; its build makes the preset modded.
  const fabric = store.gameVersions(GAME, "loader.version", { "loader.type": "fabric", version: "1.21.4" });
  assert.ok(fabric.latest !== null);
  store.createPreset(GAME, { id: "console-fabric", displayName: "Fabric", spec: { version: "1.21.4", loader: { type: "fabric", version: fabric.latest } } });
  assert.throws(() => store.gameVersions(GAME, "loader.version", { version: "1.21.4" }), /choices before it/);
  assert.throws(() => store.createPreset(GAME, { id: "bad-loader", displayName: "Bad", spec: { version: "1.21.4", loader: { type: "forge", version: "0.0.1" } } }), /not valid/);
});

test("a console preset is deleted, its worlds stay and its id is not taken again", () => {
  const gameOf = () => store.snapshot().games.find((item) => item.id === GAME)!;
  const worlds = gameOf().worlds.map((world) => world.id);
  const repository = gameOf().presets.find((preset) => preset.source.kind !== "panel")!;
  assert.throws(() => store.deletePreset(GAME, repository.id), /repository/);
  const version = store.gameVersions(GAME, "version", {}).latest;
  store.createPreset(GAME, { id: "to-delete", displayName: "To delete", spec: { version } });
  store.deletePreset(GAME, "to-delete");
  assert.equal(gameOf().presets.some((preset) => preset.id === "to-delete"), false);
  assert.deepEqual(gameOf().worlds.map((world) => world.id), worlds);
  store.deletePreset(GAME, "to-delete");
  assert.throws(() => store.createPreset(GAME, { id: "to-delete", displayName: "Again", spec: { version } }), /already exists/);
  assert.throws(() => store.deletePreset(GAME, "never-made"), /./);
});
