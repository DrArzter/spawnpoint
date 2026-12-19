import type { AccessCandidate, AccessIdentity, AccessPermission, AccessRole, ActiveSession, AppearancePreference, BackupEntry, InvitationSummary, SubscriptionState, AssistantConversation, ConsoleEntry, WorldLogRead } from "../api/contract";
import type { ControlPlaneSnapshot, Game, GamePresentation, SettingDefinition, World, WorldSession } from "../model";
import { DEFAULT_ACCENT } from "../styles/accent";
import { getStoredAmbient } from "../styles/ambient";
import { rememberedPalette } from "../styles/palette";

/** A game whose session record says nothing runs. */
function stoppedLifecycle(serverId: string): WorldSession {
  return { serverId, desiredState: "stopped", observedState: "stopped", activeSessionId: null, activeWorldId: null, updatedAtEpochSeconds: Math.floor(Date.now() / 1000), idle: null };
}

/** A game with no presets and no session running, as the demo seeds Factorio and Zomboid. */
function stoppedGame(id: string, code: string, displayName: string, worlds: Mutable<World>[], consoleSuggestions: string[], presentation: GamePresentation, { proven = true, presetForm = null, presets = [] }: { proven?: boolean; presetForm?: Mutable<Game>["presetForm"]; presets?: Mutable<Game>["presets"] } = {}): Mutable<Game> {
  return { id, code, displayName, lifecycle: stoppedLifecycle(id), settings: [], whitelist: false, playerName: null, consoleSuggestions, presentation, proven, presetForm, presets, worlds };
}

/** A fleet world that runs on a host launched for it alone (ADR-0062), up for `minutes`. */
function runningFleetWorld(id: string, displayName: string, profileId: string, release: string, address: string, minutes: number, desired = release): Mutable<World> {
  const now = Math.floor(Date.now() / 1000);
  return {
    id, displayName, profileId, sessionControlAvailable: true, connectivity: "raw", placement: "fleet", auth: null, market: "spot",
    materialization: "existing", preset: null, wipes: [], connectionAddress: address, gameSettings: { values: {}, updatedAt: null },
    release: { state: "available", generationId: null, activeRelease: release, desiredRelease: desired },
    session: { serverId: `world#${id}`, desiredState: "running", observedState: "ready", activeSessionId: `session-${id}`, activeWorldId: id, readyAtEpochSeconds: now - minutes * 60, updatedAtEpochSeconds: now, idle: null },
  };
}

/** The host a running fleet world was launched on, as the demo store names it. */
function launchedHost(worldId: string, displayName: string, instanceType: string, minutes: number) {
  return { id: `host-${worldId}`, name: `${displayName} host`, state: "running" as const, provenance: "launched" as const, instanceType, availabilityZone: "eu-central-1b", launchedAt: new Date(Date.now() - minutes * 60_000).toISOString() };
}

// Three fleet worlds run beside Survival, so the root Home lists four hosts. Island is set to a release it does not
// run yet, so Needs attention shows release drift.
function fleetRunning() {
  return [
    { game: "minecraft", world: runningFleetWorld("minecraft-hardcore-3b7e91d2", "Hardcore", "minecraft-vanilla", "1.21", "203.0.113.24:25565", 95), type: "m7i-flex.large", minutes: 95 },
    { game: "factorio", world: runningFleetWorld("factorio-island-6c20f4a8", "Island", "factorio-vanilla", "2.0.55", "203.0.113.41:34197", 260, "2.0.60"), type: "c7i.large", minutes: 260 },
    { game: "zomboid", world: runningFleetWorld("zomboid-riverside-91d5e3b0", "Riverside", "zomboid-vanilla", "42.13.1", "203.0.113.57:16261", 38), type: "r7i.large", minutes: 38 },
  ] as const;
}

// The demo mutates its own control plane, so every record it holds is mutable
// while the app keeps reading the real read-only domain types.
export type Mutable<T> = {
  -readonly [K in keyof T]: MutableValue<T[K]>;
};
type MutableValue<V> = V extends readonly (infer U)[] ? MutableValue<U>[] : V extends object ? Mutable<V> : V;

/** What an operation does and when, so a read at any time says which step it is in. */
export type OperationPlan = {
  type: "start" | "stop" | "promote" | "world";
  worldId: string;
  startedAt: number;
  durationMs: number;
  /** Time into the run where it holds still, so a picture can keep it. */
  pinAtMs?: number;
  failure?: { error: string; cause: string };
  caught?: { error: string; cause: string; stepKey: string };
};

export type DemoState = {
  snapshot: Mutable<ControlPlaneSnapshot>;
  /** What the backend stores; `assignable`, `holders` and `canDelete` are worked out per caller when they are served. */
  roles: Omit<AccessRole, "assignable" | "holders" | "editable" | "deletable">[];
  defaultRoleId: string;
  identities: Mutable<Omit<AccessIdentity, "canDelete">>[];
  candidates: Mutable<AccessCandidate>[];
  delivery: Record<string, "ready" | "notifications_off" | "bot_unavailable">;
  subscriptions: SubscriptionState;
  appearance: AppearancePreference;
  invitations: Record<string, InvitationSummary[]>;
  backups: Record<string, BackupEntry[]>;
  /** Console commands per world, newest first (ADR-0063). */
  console: Record<string, ConsoleEntry[]>;
  /** The whitelists worlds keep on their records (ADR-0066); absent when a world keeps none. */
  whitelists: Record<string, { names: string[]; updatedAt: string; updatedBy: string }>;
  /** What a running server's own whitelist holds for a world whose record keeps none (ADR-0066 amendment). */
  serverWhitelists: Record<string, string[]>;
  /** What each world edited or added in its config files (ADR-0093), by world then path; `base` is the release digest the edit started from. */
  configEdits: Record<string, Record<string, { text: string; base: string | null; updatedAt: string; updatedBy: string }>>;
  /** Log reads by id (ADR-0094); `world` keys each to its world. */
  worldLogs: Record<string, { world: string; read: WorldLogRead }>;
  /** Questions asked today, for the assistant's daily limit. */
  /** The Owner's conversations with the assistant (ADR-0096), by id. */
  conversations: Record<string, AssistantConversation>;
  /** Effects that land when their time passes; read calls settle them. */
  scheduled: { operationId: string; at: number; apply: (state: DemoState) => void }[];
  /** How far each operation has come, by id; read by the operation progress call. */
  progress: Record<string, OperationPlan>;
  counter: number;
};

export const demoSession: ActiveSession = {
  state: "active",
  demo: true,
  identity: { id: "identity-owner", displayName: "Demo owner", roleId: "owner", directGrants: [] },
  // Demo capabilities include unfinished prototypes so their screens remain
  // explorable without advertising those destinations in production.
  capabilities: ["releaseBuilds", "presetCreation", "presetDeletion", "releaseManifest", "hostMetrics", "worldMetrics", "consoleGateway", "invitations", "clientPacks", "backups", "worldLifecycle", "accessManagement", "accessInvitations", "gameSettings", "releaseFiles", "releaseDiff", "backupDownloads", "whitelist", "configFiles", "worldLog", "assistant", "releasePromotion", "operationProgress", "hostDeletion", "spend"],
  skins: null,
  role: { id: "owner", name: "Owner", description: "Full access to Spawnpoint, including access management.", protected: true, permissions: ["status.read", "connection.read", "session.start", "session.stop", "session.stop.force", "invitation.send", "metrics.read", "console.use", "whitelist.manage", "config.edit", "log.read", "assistant.use", "release.read", "release.build", "release.promote", "backup.read", "backup.download", "backup.restore", "world.manage", "host.manage", "cost.read", "access.read", "access.manage", "access.invite", "release.retire", "preset.create", "preset.delete", "access.owner.grant", "flags.manage"] },
  profile: { provider: "telegram", platformUserId: "100000001", telegramId: "100000001", username: "demo_owner", email: null, photoUrl: null },
  bootstrap: { state: "claimed", ownerId: "identity-owner", telegramId: "100000001", claimedAt: "2026-08-28T18:24:00.000Z" },
};

/** The catalogue as the backend serves it (lambdas/src/access/domain.ts), in its order. */
export const PERMISSION_CATALOGUE: readonly AccessPermission[] = [
  { id: "status.read", group: "Worlds", label: "See status", description: "See whether a game is running.", reserved: false },
  { id: "connection.read", group: "Worlds", label: "See addresses", description: "See the address a world is reachable at.", reserved: false },
  { id: "session.start", group: "Sessions", label: "Start", description: "Start a session on the shared host.", reserved: false },
  { id: "session.stop", group: "Sessions", label: "Stop", description: "Stop a session, which saves the world and backs it up first.", reserved: false },
  { id: "session.stop.force", group: "Sessions", label: "Stop with players online", description: "Stop a session while players are online, which disconnects them.", reserved: false },
  { id: "invitation.send", group: "Sessions", label: "Invite players", description: "Invite players through the Telegram bot.", reserved: false },
  { id: "metrics.read", group: "Worlds", label: "Read metrics", description: "Read session metrics.", reserved: false },
  { id: "console.use", group: "Worlds", label: "Use the console", description: "Run RCON commands, recorded against your identity.", reserved: false },
  { id: "whitelist.manage", group: "Worlds", label: "Manage the whitelist", description: "Choose which players may join a world.", reserved: false },
  { id: "config.edit", group: "Worlds", label: "Edit config files", description: "Change a world's config files, scripts included; the next start uses them. Scripts run on the server, so this is as strong as the console.", reserved: false },
  { id: "log.read", group: "Worlds", label: "Read the log", description: "Read a running world's recent log, without addresses or player names.", reserved: false },
  { id: "assistant.use", group: "Worlds", label: "Ask the assistant", description: "Ask an AI model to explain a world's log; each answer is paid for by the deployment.", reserved: true },
  { id: "release.read", group: "Releases", label: "See releases", description: "See presets and the releases built from them.", reserved: false },
  { id: "release.build", group: "Releases", label: "Build", description: "Build releases and retry failed build attempts.", reserved: false },
  { id: "release.promote", group: "Releases", label: "Promote", description: "Move a world onto another release.", reserved: false },
  { id: "release.retire", group: "Releases", label: "Retire", description: "Retire a release, so no world can move onto it.", reserved: false },
  { id: "preset.create", group: "Releases", label: "Create presets", description: "Make a preset in the console, from its game's version and settings.", reserved: false },
  { id: "preset.delete", group: "Releases", label: "Delete presets", description: "Delete a preset made in the console. Its worlds keep working.", reserved: false },
  { id: "backup.read", group: "Backups", label: "See backups", description: "List the verified backups of a world.", reserved: false },
  { id: "backup.download", group: "Backups", label: "Download", description: "Download a world's backup archives, each recorded against your identity.", reserved: false },
  { id: "backup.restore", group: "Backups", label: "Restore", description: "Restore a backup, which opens a new wipe.", reserved: false },
  { id: "world.manage", group: "Worlds", label: "Manage worlds", description: "Create, wipe, archive and permanently delete worlds, and change their game settings.", reserved: false },
  { id: "host.manage", group: "Hosts", label: "Delete hosts", description: "Delete a persistent host once no world is placed on it.", reserved: false },
  { id: "cost.read", group: "Deployment", label: "See spend", description: "See this month's AWS spend for the whole account.", reserved: false },
  { id: "flags.manage", group: "Deployment", label: "Switch features", description: "Switch the panel's features off and on for every person; each change is recorded.", reserved: true },
  { id: "access.read", group: "Access", label: "See access", description: "See who has access and which role they hold.", reserved: false },
  { id: "access.manage", group: "Access", label: "Manage access", description: "Approve people, change their roles and delete identities.", reserved: false },
  { id: "access.invite", group: "Access", label: "Invite people", description: "Invite a person to the panel by email.", reserved: false },
  { id: "access.owner.grant", group: "Access", label: "Grant Owner", description: "Give or take the Owner role, and add direct grants.", reserved: true },
];

// server/games/minecraft/settings.json as the API serves it (ADR-0064); a test
// holds the two together.
export const MINECRAFT_SETTINGS: readonly Mutable<SettingDefinition>[] = [
  { id: "difficulty", label: "Difficulty", type: "choice", default: "normal", choices: [{ value: "peaceful", label: "Peaceful" }, { value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }] },
  { id: "game_mode", label: "Game mode", type: "choice", default: "survival", hint: "Players who join for the first time get it. Players already in the world keep theirs.", choices: [{ value: "survival", label: "Survival" }, { value: "creative", label: "Creative" }, { value: "adventure", label: "Adventure" }, { value: "spectator", label: "Spectator" }] },
  { id: "max_players", label: "Player limit", type: "integer", default: 20, min: 1, max: 100 },
  { id: "motd", label: "Server list message", type: "text", default: "A Minecraft Server", maxLength: 59, pattern: "^[A-Za-z0-9 .,!?'()&+#/:-]+$", hint: "Letters, digits, spaces and . , ! ? ' ( ) & + # / : -" },
  { id: "pvp", label: "Player versus player", type: "boolean", default: true },
  { id: "allow_flight", label: "Allow flight", type: "boolean", default: false, hint: "Turn it on for mods with jetpacks or flight, or the server kicks players who fly." },
  { id: "spawn_monsters", label: "Hostile mobs", type: "boolean", default: true },
  { id: "view_distance", label: "View distance", type: "integer", default: 10, min: 3, max: 32, hint: "In chunks. A larger distance uses more of the host's memory and CPU." },
  { id: "simulation_distance", label: "Simulation distance", type: "integer", default: 10, min: 3, max: 32, hint: "In chunks. A larger distance uses more of the host's memory and CPU." },
];

/** The config files a game's release carries; the demo has rules for Minecraft only (ADR-0093). `bytes` is stated for a file the panel cannot open. */
export const DEMO_CONFIG_RELEASE: Readonly<Record<string, Readonly<{ roots: readonly string[]; maxBytes: number; files: readonly Readonly<{ path: string; text: string; bytes?: number; editable?: boolean }>[] }>>> = {
  minecraft: {
    roots: ["config", "defaultconfigs"],
    maxBytes: 262_144,
    files: [
      { path: "config/claims.toml", text: "[claims]\nmax_chunks = 100\nallow_pvp = true\n" },
      { path: "config/mod/server.toml", text: "# Server rules\n[general]\nspawn_protection = 16\nview_distance = 10\n\n[mobs]\nspawn_limit = 70\n" },
      { path: "defaultconfigs/ftbchunks-world.snbt", text: "{\n\tclaim_limit: 50\n\tforce_load_limit: 10\n}\n" },
      { path: "config/large.bin", text: "", bytes: 6_291_456, editable: false },
    ],
  },
};

/** What the front door's shelf shows of a game: its name, its code and its look. */
export type ShelfGame = Readonly<{ id: string; code: string; displayName: string; presentation: GamePresentation }>;

/**
 * Every game Spawnpoint ships, for the front door's shelf: the demo's games, then the modules the demo holds no world
 * of, as server/games/<game>/game.json names them. Those draw no mark of their own yet, so they show their letter.
 */
export function shelfGames(): readonly ShelfGame[] {
  const unmarked: GamePresentation = { tint: null, scene: null, mark: null };
  return [
    ...initialState().snapshot.games.map(({ id, code, displayName, presentation }) => ({ id, code, displayName, presentation })),
    { id: "valheim", code: "VH", displayName: "Valheim", presentation: unmarked },
    { id: "palworld", code: "PW", displayName: "Palworld", presentation: unmarked },
  ];
}

export function initialState(): DemoState {
  const fleet = fleetRunning();
  const state = seedState(fleet.map((item) => launchedHost(item.world.id, item.world.displayName, item.type, item.minutes + 4)));
  for (const item of fleet) state.snapshot.games.find((game) => game.id === item.game)!.worlds.push(item.world);
  return state;
}

function seedState(launched: ReturnType<typeof launchedHost>[]): DemoState {
  return {
    snapshot: {
      observedAt: new Date().toISOString(),
      // Fleet by default (ADR-0062): a new world gets a host of its own. Survival and
      // Vanilla stay configured, so the demo still shows the one shared host.
      deployment: { placement: "fleet", launchEnabled: true, dnsAvailable: false },
      operations: [],
      hosts: [{ id: "host-game", name: "Shared game host", state: "running", provenance: "configured", instanceType: "m7i-flex.large", availabilityZone: "eu-central-1a", launchedAt: "2026-09-14T18:32:00.000Z" }, ...launched],
      games: [
        {
          id: "minecraft",
          code: "MC",
          displayName: "Minecraft",
          settings: [...MINECRAFT_SETTINGS],
          whitelist: true,
          // As server/games/minecraft/game.json states them.
          playerName: { pattern: String.raw`^\w{3,16}$`, hint: "3 to 16 letters, digits or underscores, as the player types it" },
          consoleSuggestions: ["list", "save-all", "say Server stops in 5 minutes"],
          presentation: { tint: "teal", scene: "creeper", mark: { viewBox: "0 0 512 512", d: "M256 24.585L51.47 118.989 256 213.394l204.53-94.405zM38.998 133.054v258.353L247 487.415V229.063zm434.004 0L265 229.062v258.353l208.002-96.008z" } },
          proven: true,
          // As server/games/minecraft/preset.schema.json describes the form.
          presetForm: [
            { path: "version", label: "Minecraft version", kind: "list", options: [], none: null, dependsOn: [] },
            { path: "loader.type", label: "Loader", kind: "choice", options: [{ value: "fabric", label: "Fabric" }, { value: "forge", label: "Forge" }], none: { label: "Vanilla", omits: "loader" }, dependsOn: [] },
            { path: "loader.version", label: "Loader version", kind: "list", options: [], none: null, dependsOn: ["loader.type", "version"] },
          ],
          lifecycle: { serverId: "minecraft", desiredState: "running", observedState: "ready", activeSessionId: "session-42", activeWorldId: "minecraft-survival-12345678", readyAtEpochSeconds: Math.floor(Date.now() / 1000) - 11_520, updatedAtEpochSeconds: Math.floor(Date.now() / 1000), idle: { playersOnline: 3, consecutiveEmpty: 0, lastObservedAtEpochSeconds: Math.floor(Date.now() / 1000) - 45, freshUntilEpochSeconds: Math.floor(Date.now() / 1000) + 2_055 } },
          presets: [
            { id: "industrial", displayName: "Industrial", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" }, profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3", buildAvailable: true },
            { id: "skyblock", displayName: "Skyblock", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "2b8e04f7a1c63d95e0847bf21a5d3906c7e4128b" }, profileDigest: "9c1e57a30b8d426fa9e271c04b5f83da6017e94b2c85fd30a7b16e2f48c0d95a", releases: [], buildStatus: "failed", latestRelease: null, buildAvailable: true, build: { release: "1.0", attempt: 1, state: "failed", requestedAt: "2026-09-14T18:00:00Z", profileDigest: "9c1e57a30b8d426fa9e271c04b5f83da6017e94b2c85fd30a7b16e2f48c0d95a" } },
            // Made in the console (ADR-0116): vanilla, no repository behind it.
            { id: "vanilla", displayName: "Vanilla 1.21.4", source: { kind: "panel", revision: "c4f1a07e93b25d68e1f04a9c3b7d2e5f8a61c09d4e7b3f25a8c06d91e4b7f3a2" }, profileDigest: "5e2b9d04c71a83f6e0d49b2c7a15f8e3d06b94c2a7e15f38d0c4b9e27a6f1d85", releases: ["1.0"], buildStatus: "ready", latestRelease: "1.0", buildAvailable: false },
            // The config was edited, the build of the new revision failed, and the release a world runs is still published (ADR-0042).
            { id: "prominence", displayName: "Prominence II", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "185db5e3c94a07d2f6b81e4c5a90d37f2e61b8c4" }, profileDigest: "34cc6e0b92d7a15f38c40e9b7d2a61f85c03e9d47b1a6f28c5e03d97a4b8162f", releases: ["39127124115.1"], olderReleases: ["39127124115.1"], buildStatus: "failed", latestRelease: "39127124115.1", buildAvailable: true, build: { release: "45023300711.1", attempt: 1, state: "failed", requestedAt: "2026-11-22T09:00:00Z", profileDigest: "34cc6e0b92d7a15f38c40e9b7d2a61f85c03e9d47b1a6f28c5e03d97a4b8162f" } },
          ],
          worlds: [
            {
              id: "minecraft-survival-12345678",
              displayName: "Survival",
              profileId: "industrial",
              sessionControlAvailable: true,
              connectivity: "zerotier",
              placement: "configured",
              auth: null,
              market: null,
              session: null,
              materialization: "existing",
              preset: { id: "industrial", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" }, profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
              wipes: [
                { id: "gen-4a1f7c02e89b5d3641ca0e7852bd93f0", number: 1, state: "closed", createdAt: "2026-04-01T12:00:00.000Z", closedAt: "2026-08-20T12:00:00.000Z", originRelease: "1.1" },
                { id: "gen-c73b18ae5f0492d6817be30a4c95f2d1", number: 2, state: "current", createdAt: "2026-08-20T12:00:00.000Z", closedAt: null, originRelease: "1.2" },
              ],
              connectionAddress: "172.29.23.24:25565",
              release: { state: "available", generationId: "gen-c73b18ae5f0492d6817be30a4c95f2d1", activeRelease: "1.2", desiredRelease: "1.2" },
              gameSettings: { values: { difficulty: "hard", allow_flight: true }, updatedAt: "2026-09-20T18:00:00.000Z" },
            },
            {
              id: "vanilla",
              displayName: "Vanilla",
              profileId: "minecraft-vanilla",
              sessionControlAvailable: true,
              connectivity: "zerotier",
              placement: "configured",
              auth: null,
              market: null,
              session: null,
              materialization: "existing",
              preset: null,
              wipes: [],
              connectionAddress: "172.29.23.24:25565",
              release: { state: "available", generationId: null, activeRelease: "1.21", desiredRelease: "1.21" },
              // A legacy world has no record to keep settings in.
              gameSettings: { values: {}, updatedAt: null },
            },
            {
              id: "minecraft-creative-5e1c9a07",
              displayName: "Creative",
              profileId: "industrial",
              sessionControlAvailable: true,
              connectivity: "raw",
              placement: "fleet",
              auth: "game",
              market: "spot",
              materialization: "existing",
              preset: { id: "industrial", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" }, profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
              wipes: [{ id: "gen-5e1c9a07d3b84f26a0c71e95b8f2d430", number: 1, state: "current", createdAt: "2026-10-02T12:00:00.000Z", closedAt: null, originRelease: "1.2" }],
              // A stopped fleet world has no host, so no address.
              connectionAddress: null,
              // One release behind the preset, so the demo can update it forward.
              release: { state: "available", generationId: "gen-5e1c9a07d3b84f26a0c71e95b8f2d430", activeRelease: "1.2", desiredRelease: "1.2" },
              session: null,
              gameSettings: { values: { game_mode: "creative" }, updatedAt: "2026-10-02T12:00:00.000Z" },
            },
            {
              // Created and never started: no release has run, so its release may still change (ADR-0078).
              id: "minecraft-sandbox-8d41f0b6",
              displayName: "Sandbox",
              profileId: "industrial",
              sessionControlAvailable: true,
              connectivity: "raw",
              placement: "fleet",
              auth: "game",
              market: "on-demand",
              materialization: "existing",
              preset: { id: "industrial", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5" }, profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
              wipes: [{ id: "gen-8d41f0b6a2c75e39b1046fd8c3e97a52", number: 1, state: "current", createdAt: "2026-11-21T12:00:00.000Z", closedAt: null, originRelease: "1.2" }],
              connectionAddress: null,
              release: { state: "available", generationId: "gen-8d41f0b6a2c75e39b1046fd8c3e97a52", activeRelease: null, desiredRelease: "1.2", runCount: 0 },
              session: null,
              gameSettings: { values: {}, updatedAt: null },
            },
          ],
        },
        stoppedGame("factorio", "FA", "Factorio", [
            { id: "factorio", displayName: "Factorio vanilla", profileId: "factorio-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "existing", preset: null, wipes: [], connectionAddress: "172.29.23.24:34197", release: { state: "unconfigured", generationId: null, activeRelease: null, desiredRelease: null } },
            // A world that can start, so the demo can show a running Factorio host.
            { id: "factorio-megabase", displayName: "Megabase", profileId: "factorio-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "existing", preset: null, wipes: [], connectionAddress: "172.29.23.24:34197", release: { state: "available", generationId: null, activeRelease: "2.0.55", desiredRelease: "2.0.55" } },
            { id: "factorio-archive", displayName: "Archived rail world", profileId: "factorio-rail", sessionControlAvailable: false, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "archived", preset: null, wipes: [], connectionAddress: null, release: { state: "available", generationId: null, activeRelease: "1.0", desiredRelease: "1.0" } },
        ], ["/players online", "/server-save", "/time"], { tint: "amber", scene: "gear", mark: { viewBox: "0 0 512 512", d: "M234.875 18.78c-26.087 2.367-51.557 8.56-74.875 18.782 15.37 32.763 14.222 66.706-6.72 82.407-20.835 15.617-54.055 7.965-81.124-15.69-16.246 19.452-29.336 41.36-38.875 65.626 33.83 12.333 56.635 37.665 52.94 63.5-3.698 25.835-32.697 43.74-68.626 46.094 2.338 25.796 8.91 50.778 18.937 73.875 17.81-8.182 35.793-11.09 51.095-8.938 13.032 1.87 23.927 7.015 31.156 16.657 15.817 21.097 7.603 54.713-16.78 81.97 19.516 16.35 42.216 29.444 66.594 39.03 12.33-33.828 37.655-56.634 63.5-52.938 25.844 3.697 43.74 32.696 46.094 68.625 26.087-2.365 51.557-8.555 74.875-18.78-15.766-32.997-14.26-67.588 6.843-83.406 9.64-7.23 22.568-9.022 35.594-7.125 15.112 2.16 31.19 10.25 45.563 22.78 16.088-19.345 29.4-41.51 38.875-65.594-33.83-12.332-56.635-37.653-52.938-63.5 3.697-25.846 32.665-43.772 68.594-46.125-2.36-25.944-8.774-50.663-18.906-73.874-32.612 15.117-66.66 13.145-82.282-7.687-15.696-20.944-7.252-53.86 16.688-81-19.52-16.352-42.248-29.447-66.625-39.032-12.332 33.828-37.657 56.66-63.5 52.968-25.846-3.693-43.744-32.696-46.095-68.625zm21.656 95.126c79.626 0 144.376 64.752 144.376 144.375 0 79.626-64.75 144.376-144.375 144.376-79.624 0-144.374-64.75-144.374-144.375 0-79.624 64.75-144.374 144.375-144.374zm0 18.688c-69.524 0-125.686 56.162-125.686 125.687 0 69.526 56.162 125.69 125.687 125.69 69.526 0 125.69-56.164 125.69-125.69 0-69.522-56.164-125.686-125.69-125.686zm.033 15.125c61.094 0 110.625 49.53 110.625 110.624 0 61.095-49.53 110.625-110.625 110.625s-110.625-49.53-110.625-110.626c0-61.095 49.53-110.625 110.625-110.625z" } }, { proven: true, presetForm: [{ path: "version", label: "Factorio version", kind: "list", options: [], none: null, dependsOn: [] }] }),
        stoppedGame("zomboid", "PZ", "Project Zomboid", [
            { id: "zomboid", displayName: "Project Zomboid vanilla", profileId: "zomboid-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "not_created", preset: null, wipes: [], connectionAddress: "172.29.23.24:16261", release: { state: "unconfigured", generationId: null, activeRelease: null, desiredRelease: null } },
            // A world that can start, so the demo can show a running Zomboid host.
            { id: "zomboid-muldraugh", displayName: "Muldraugh", profileId: "zomboid-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "existing", preset: null, wipes: [], connectionAddress: "172.29.23.24:16261", release: { state: "available", generationId: null, activeRelease: "42.13.1", desiredRelease: "42.13.1" } },
        ], ["players", "save", "servermsg \"Server stops in 5 minutes\""], { tint: "rose", scene: "zombie", mark: { viewBox: "112 56 304 304", d: "M30.653 470.114l55.34-20.32 84.09-19.62 10.78 18.22 25 15.92 41.34-5.41 27.86 8.41 39.41 1.4 36.71-34.72 46.68 19.3 37.84 9.11 58.628 32.737H17.67zm238.6-202.77l-6 10c10.09 6.1 21.58 6.39 32.88 3.21a92.26 92.26 0 0 0 15.72-6.22c-.31 6.28-.36 16.58-.19 29.29l-18.82-2.87 3.86 115 19.72-.85c.69 9.53 1.45 18.47 2.27 26.44l-10.72 10.14-30.09-1.07-25.79-7.77-3.5-1.06-3.62.47-35.2 4.59-4.89-3.12c8.11-37.88 17.45-123.11 19.51-141.7.89-7.27 1.226-14.6 1-21.92l9.89-5.34.7-6.39-3-6.52h-8.88l-4.65-9.13-1.83.63a30 30 0 0 0-2.63-3.11l-.08-.08-24-25.88 2.36-6-1.18-7.08-8.51-2.36-2.07-10-13.35.87-30.95-33.39c.53-4.33 3-9.83 6.9-14.16 3.7-4.16 8.26-6.81 11.88-7.54l59 62.41 9.49-6.55-43.09-89.08c1.73-4 5.71-8.14 10.73-10.83 4.84-2.6 10.11-3.49 13.75-3l45.5 92.27 11-3.53-16.29-98.92c2.68-2.68 7.66-5.23 13-6a27.14 27.14 0 0 1 3.55-.27h1.17a21.3 21.3 0 0 1 9.93 2.59l15.06 94.32 11.43.35 17.77-80.41c5.89 4.64 19.24 15.77 19.24 15.77l7.25-2.3-19.62 89.33h.06l-1.44 6.31-.64 2.88 8.88 5.78c14.3-8.86 28.38-18 40.27-22.17 7.78-2.7 14.2-3.2 19.36-1.17 4.25 1.67 8.26 5.37 11.9 12.43-29.73 14.51-55.85 34.55-78.25 48.74-11.87 7.52-22.69 13.34-32 16-9.31 2.66-16.73 2.22-23.75-2.03zm-9.84 65.39v26l11.38 9.15-4.78 6.2.28 18.89 8.3 9.15 11.94 9.9-3.6-107.26-8.34 5.56-7.74 22.43h-7.44z" } }, {
          proven: false,
          // ADR-0118 section 7: a Zomboid preset follows a Workshop collection.
          presetForm: [
            { path: "version", label: "Zomboid build", kind: "list", options: [], none: null, dependsOn: [] },
            { path: "mods.collection", label: "Workshop collection", kind: "collection", source: "steam-workshop", options: [], none: null, dependsOn: [] },
          ],
          presets: [
            // Made in the console from a collection; the collection moved on since its revision took the snapshot.
            { id: "survivors", displayName: "Survivors' mods", source: { kind: "panel", revision: "e81c4a07b3d95f62a0e4c8b1d7f3a95e2c06b48d1a7f3e95c0b2d4a68e1f7c39" }, profileDigest: "2c7f0e4a9b1d63e85a0c4f7b2e9d1a36c8f05b47e2a9d1c63f0b8e4a7d25c91e", releases: ["1.0"], buildStatus: "ready", latestRelease: "1.0", buildAvailable: true },
            { id: "zomboid-vanilla", displayName: "Zomboid vanilla", source: { kind: "github-snapshot", repository: "https://github.com/example/my-docker-minecraft-server-config", commit: "5d0e9a3c71b24f86e0a3d5c9b1f7e2a4c8d06b39" }, profileDigest: "7a3e1c95d0b24f68e1a9c3d57b2f0e4a6c81d39b5e0f27a4c6d18b93e5f0a2c7", releases: ["42.13.1"], buildStatus: "ready", latestRelease: "42.13.1", buildAvailable: true },
          ],
        }),
      ],
    },
    roles: [
      { id: "viewer", name: "Viewer", description: "Can see coarse server status only.", permissions: ["status.read"], builtIn: true, protected: false, version: 1 },
      { id: "player", name: "Player", description: "Can view connection details, start a session and invite players.", permissions: ["status.read", "connection.read", "session.start", "invitation.send"], builtIn: true, protected: false, version: 1 },
      { id: "operator", name: "Operator", description: "Can operate sessions, console, metrics, releases and backups.", permissions: ["status.read", "connection.read", "session.start", "session.stop", "invitation.send", "metrics.read", "console.use", "whitelist.manage", "release.read", "release.build", "backup.read"], builtIn: true, protected: false, version: 1 },
      { id: "owner", name: "Owner", description: "Full access to Spawnpoint, including access management.", permissions: PERMISSION_CATALOGUE.map((entry) => entry.id), builtIn: true, protected: true, version: 1 },
      { id: "guest", name: "Guest", description: "Can see status and connection details.", permissions: ["status.read", "connection.read"], builtIn: false, protected: false, version: 1 },
    ],
    defaultRoleId: "viewer",
    identities: [
      { id: "identity-owner", displayName: "Demo owner", roleId: "owner", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "100000001", handle: "demo_owner", verified: true }, { platform: "zerotier", value: "b9bc15e2cf", handle: null, verified: true }] },
      { id: "identity-alex", displayName: "Alex", roleId: "player", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "100000004", handle: null, verified: true }] },
      { id: "identity-taylor", displayName: "Taylor", roleId: "viewer", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "998120144", handle: null, verified: true }] },
      { id: "identity-casey", displayName: "Casey", roleId: "player", directGrants: [], photoUrl: null, links: [{ platform: "password", value: "5b1c6e0a-2d4f-4a8e-9c3b-7e6f5d4c3b2a", handle: "casey@example.com", verified: false }] },
    ],
    candidates: [
      { platform: "telegram", platformUserId: "100000002", displayName: "Jordan", username: "jordan", email: null, photoUrl: null, status: "REQUESTED", firstSeenAt: "2026-09-14T17:20:00.000Z", lastSeenAt: "2026-09-14T18:10:00.000Z", requestedAt: "2026-09-14T18:10:00.000Z" },
      { platform: "password", platformUserId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", displayName: "Riley", username: null, email: "riley@example.com", photoUrl: null, status: "REQUESTED", firstSeenAt: "2026-09-15T20:05:00.000Z", lastSeenAt: "2026-09-15T20:06:00.000Z", requestedAt: "2026-09-15T20:06:00.000Z" },
      { platform: "telegram", platformUserId: "100000003", displayName: "Morgan", username: null, email: null, photoUrl: null, status: "OBSERVED", firstSeenAt: "2026-09-13T09:02:00.000Z", lastSeenAt: "2026-09-14T11:41:00.000Z", requestedAt: null },
    ],
    delivery: { "identity-alex": "ready", "identity-taylor": "notifications_off", "identity-casey": "bot_unavailable" },
    subscriptions: {
      "minecraft.started": true, "minecraft.stopped": true, "factorio.started": true, "factorio.stopped": false,
      "invitation.broadcast": true, "invitation.direct": true,
    },
    // The demo account remembers what this browser chose; a ?palette= paints a visit without becoming the account's.
    appearance: { theme: "system", accent: DEFAULT_ACCENT, palette: rememberedPalette(), ambient: getStoredAmbient() },
    invitations: {
      "minecraft/minecraft-survival-12345678": [
        { id: "invite-1", audience: "broadcast", status: "DELIVERED", recipientCount: null, targetCount: 2, successCount: 2, failureCount: 0, createdAt: "2026-09-14T17:55:00.000Z" },
      ],
    },
    backups: {
      "minecraft/minecraft-survival-12345678": [
        { key: "worlds/minecraft-survival-12345678/archives/20260914T173200Z", archiveName: "minecraft-survival-12345678-20260914T173200Z.tar.zst", checksum: "8b4e3a7d24c09ea61de95cdb613cfb9bea802cff4cb67f2ed0a910832d96f231", generationId: "gen-c73b18ae5f0492d6817be30a4c95f2d1", sizeBytes: 184549376, storedAt: "2026-09-14T17:32:00.000Z", release: "1.2", releaseSource: "recorded" },
        { key: "worlds/minecraft-survival-12345678/archives/20260912T221500Z", archiveName: "minecraft-survival-12345678-20260912T221500Z.tar.zst", checksum: "294c47d3cbd1d52ed7117338b0e44a28d5ae53b9b0ad9f563172c8b4fbfd19cc", generationId: "gen-4a1f7c02e89b5d3641ca0e7852bd93f0", sizeBytes: 178257920, storedAt: "2026-09-12T22:15:00.000Z", release: "1.1", releaseSource: "ran" },
      ],
      "factorio/factorio": [
        { key: "worlds/factorio/archives/20260908T201100Z", archiveName: "factorio-20260908T201100Z.tar.zst", checksum: "5f2d0c7b9a1e4438ac6f05d2e7b3418c9d6a2f7e0b5c84913ad2e6f70b9c3d55", generationId: null, sizeBytes: 42991616, storedAt: "2026-09-08T20:11:00.000Z", release: null, releaseSource: null },
      ],
    },
    console: {
      "minecraft/minecraft-survival-12345678": [
        { id: "console-2", at: "2026-09-14T18:41:12.000Z", identityId: "identity-alex", displayName: "Alex", agent: null, worldId: "minecraft-survival-12345678", command: "time set day", status: "succeeded", output: "Set the time to 1000" },
        { id: "console-1", at: "2026-09-14T18:40:03.000Z", identityId: "identity-owner", displayName: "Demo owner", agent: null, worldId: "minecraft-survival-12345678", command: "list", status: "succeeded", output: "There are 3 of a max of 20 players online: Alex, Taylor, Casey" },
      ],
    },
    whitelists: {
      "minecraft/minecraft-survival-12345678": { names: ["DemoOwner", "Alex", "Taylor", "Casey"], updatedAt: "2026-09-14T18:20:00.000Z", updatedBy: "Demo owner" },
    },
    serverWhitelists: {
      "minecraft/minecraft-creative-5e1c9a07": ["DemoOwner", "Taylor"],
    },
    worldLogs: {},
    conversations: {},
    configEdits: {
      // The release's claims.toml has changed since this edit started from it.
      "minecraft/minecraft-survival-12345678": {
        "config/claims.toml": { text: "[claims]\nmax_chunks = 200\nallow_pvp = false\n", base: "a-release-digest-the-release-has-since-replaced", updatedAt: "2026-11-20T19:05:00.000Z", updatedBy: "Demo owner" },
      },
    },
    scheduled: [],
    progress: {},
    counter: 0,
  };
}
