import type { AccessCandidate, AccessIdentity, AccessPermission, AccessRole, ActiveSession, AppearancePreference, BackupEntry, InvitationSummary, SubscriptionState } from "../api/contract";
import type { AssistantConversation, ConsoleEntry, WorldLogRead } from "../api/contract";
import type { ControlPlaneSnapshot, Game, GamePresentation, SettingDefinition, World, WorldSession } from "../model";
import { DEFAULT_ACCENT } from "../styles/accent";
import { rememberedPalette } from "../styles/palette";

/** A game whose session record says nothing runs. */
function stoppedLifecycle(serverId: string): WorldSession {
  return { serverId, desiredState: "stopped", observedState: "stopped", activeSessionId: null, activeWorldId: null, updatedAtEpochSeconds: Math.floor(Date.now() / 1000), idle: null };
}

/** A game with no presets and no session running, as the demo seeds Factorio and Zomboid. */
function stoppedGame(id: string, code: string, displayName: string, worlds: Mutable<World>[], consoleSuggestions: string[], presentation: GamePresentation, proven = true): Mutable<Game> {
  return { id, code, displayName, lifecycle: stoppedLifecycle(id), settings: [], whitelist: false, playerName: null, consoleSuggestions, presentation, proven, presets: [], worlds };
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
  identity: { id: "identity-owner", displayName: "DrArzter", roleId: "owner", directGrants: [] },
  // Demo capabilities include unfinished prototypes so their screens remain
  // explorable without advertising those destinations in production.
  capabilities: ["releaseBuilds", "releaseManifest", "hostMetrics", "worldMetrics", "consoleGateway", "invitations", "clientPacks", "backups", "worldLifecycle", "accessManagement", "accessInvitations", "gameSettings", "releaseFiles", "releaseDiff", "backupDownloads", "whitelist", "configFiles", "worldLog", "assistant", "releasePromotion", "operationProgress", "hostDeletion"],
  skins: null,
  role: { id: "owner", name: "Owner", description: "Full access to Spawnpoint, including access management.", protected: true, permissions: ["status.read", "connection.read", "session.start", "session.stop", "session.stop.force", "invitation.send", "metrics.read", "console.use", "whitelist.manage", "config.edit", "log.read", "assistant.use", "release.read", "release.build", "release.promote", "backup.read", "backup.download", "backup.restore", "world.manage", "host.manage", "access.read", "access.manage", "access.invite", "release.retire", "access.owner.grant"] },
  profile: { provider: "telegram", platformUserId: "100000001", telegramId: "100000001", username: "drarzter", email: null, photoUrl: null },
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
  { id: "config.edit", group: "Worlds", label: "Edit config files", description: "Change a world's config files; they apply at its next start.", reserved: false },
  { id: "log.read", group: "Worlds", label: "Read the log", description: "Read a running world's recent log, without addresses or player names.", reserved: false },
  { id: "assistant.use", group: "Worlds", label: "Ask the assistant", description: "Ask an AI model to explain a world's log; each answer is paid for by the deployment.", reserved: true },
  { id: "release.read", group: "Releases", label: "See releases", description: "See presets and the releases built from them.", reserved: false },
  { id: "release.build", group: "Releases", label: "Build", description: "Build releases and retry failed build attempts.", reserved: false },
  { id: "release.promote", group: "Releases", label: "Promote", description: "Move a world onto another release.", reserved: false },
  { id: "release.retire", group: "Releases", label: "Retire", description: "Retire a release, so no world can move onto it.", reserved: false },
  { id: "backup.read", group: "Backups", label: "See backups", description: "List the verified backups of a world.", reserved: false },
  { id: "backup.download", group: "Backups", label: "Download", description: "Download a world's backup archives, each recorded against your identity.", reserved: false },
  { id: "backup.restore", group: "Backups", label: "Restore", description: "Restore a backup, which opens a new wipe.", reserved: false },
  { id: "world.manage", group: "Worlds", label: "Manage worlds", description: "Create, wipe, archive and permanently delete worlds, and change their game settings.", reserved: false },
  { id: "host.manage", group: "Hosts", label: "Delete hosts", description: "Delete a persistent host once no world is placed on it.", reserved: false },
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

export function initialState(): DemoState {
  return {
    snapshot: {
      observedAt: new Date().toISOString(),
      // Fleet by default (ADR-0062): a new world gets a host of its own. Rostik and
      // Vanilla stay configured, so the demo still shows the one shared host.
      deployment: { placement: "fleet", launchEnabled: true, dnsAvailable: false },
      operations: [],
      hosts: [{ id: "host-game", name: "Shared game host", state: "running", provenance: "configured", instanceType: "m7i-flex.large", availabilityZone: "eu-central-1a", launchedAt: "2026-09-14T18:32:00.000Z" }],
      games: [
        {
          id: "minecraft",
          code: "MC",
          displayName: "Minecraft",
          settings: [...MINECRAFT_SETTINGS],
          whitelist: true,
          // As server/games/minecraft/game.json states them.
          playerName: { pattern: "^\\w{3,16}$", hint: "3 to 16 letters, digits or underscores, as the player types it" },
          consoleSuggestions: ["list", "save-all", "say Server stops in 5 minutes"],
          presentation: { tint: "teal", glyph: "cube", scene: "creeper" },
          proven: true,
          lifecycle: { serverId: "minecraft", desiredState: "running", observedState: "ready", activeSessionId: "session-42", activeWorldId: "minecraft-rostik-12345678", readyAtEpochSeconds: Math.floor(Date.now() / 1000) - 11_520, updatedAtEpochSeconds: Math.floor(Date.now() / 1000), idle: { playersOnline: 3, consecutiveEmpty: 0, lastObservedAtEpochSeconds: Math.floor(Date.now() / 1000) - 45, freshUntilEpochSeconds: Math.floor(Date.now() / 1000) + 2_055 } },
          presets: [
            { id: "industrial", displayName: "Industrial", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5", profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3", buildAvailable: true },
            { id: "skyblock", displayName: "Skyblock", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "2b8e04f7a1c63d95e0847bf21a5d3906c7e4128b", profileDigest: "9c1e57a30b8d426fa9e271c04b5f83da6017e94b2c85fd30a7b16e2f48c0d95a", releases: [], buildStatus: "failed", latestRelease: null, buildAvailable: true, build: { release: "1.0", attempt: 1, state: "failed", requestedAt: "2026-09-14T18:00:00Z", profileDigest: "9c1e57a30b8d426fa9e271c04b5f83da6017e94b2c85fd30a7b16e2f48c0d95a" } },
            // The config was edited, the build of the new revision failed, and the release a world runs is still published (ADR-0042).
            { id: "prominence", displayName: "Prominence II", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "185db5e3c94a07d2f6b81e4c5a90d37f2e61b8c4", profileDigest: "34cc6e0b92d7a15f38c40e9b7d2a61f85c03e9d47b1a6f28c5e03d97a4b8162f", releases: ["39127124115.1"], olderReleases: ["39127124115.1"], buildStatus: "failed", latestRelease: "39127124115.1", buildAvailable: true, build: { release: "45023300711.1", attempt: 1, state: "failed", requestedAt: "2026-11-22T09:00:00Z", profileDigest: "34cc6e0b92d7a15f38c40e9b7d2a61f85c03e9d47b1a6f28c5e03d97a4b8162f" } },
          ],
          worlds: [
            {
              id: "minecraft-rostik-12345678",
              displayName: "Rostik",
              profileId: "industrial",
              sessionControlAvailable: true,
              connectivity: "zerotier",
              placement: "configured",
              auth: null,
              market: null,
              session: null,
              materialization: "existing",
              preset: { id: "industrial", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5", profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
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
              preset: { id: "industrial", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5", profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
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
              preset: { id: "industrial", repository: "https://github.com/DrArzter/my-docker-minecraft-server-config", commit: "7f3c19ab4d0e52b8916cfa07d5e483126bd90af5", profileDigest: "41d9a8e0c73b5f26184ad0e9cb7f3520a6e81d4c95f27b03ea6d183c7b40f9e2", releases: ["1.1", "1.2", "1.3"], buildStatus: "ready", latestRelease: "1.3" },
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
        ], ["/players online", "/server-save", "/time"], { tint: "amber", glyph: "gear", scene: "gear" }),
        stoppedGame("zomboid", "PZ", "Project Zomboid", [
            { id: "zomboid", displayName: "Project Zomboid vanilla", profileId: "zomboid-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "not_created", preset: null, wipes: [], connectionAddress: "172.29.23.24:16261", release: { state: "unconfigured", generationId: null, activeRelease: null, desiredRelease: null } },
            // A world that can start, so the demo can show a running Zomboid host.
            { id: "zomboid-muldraugh", displayName: "Muldraugh", profileId: "zomboid-vanilla", sessionControlAvailable: true, connectivity: "zerotier", placement: "configured", auth: null, market: null, session: null, gameSettings: { values: {}, updatedAt: null }, materialization: "existing", preset: null, wipes: [], connectionAddress: "172.29.23.24:16261", release: { state: "available", generationId: null, activeRelease: "42.13.1", desiredRelease: "42.13.1" } },
        ], ["players", "save", "servermsg \"Server stops in 5 minutes\""], { tint: "rose", glyph: "grid", scene: "zombie" }, false),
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
      { id: "identity-owner", displayName: "DrArzter", roleId: "owner", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "100000001", handle: "drarzter", verified: true }, { platform: "zerotier", value: "b9bc15e2cf", handle: null, verified: true }] },
      { id: "identity-alex", displayName: "Alex", roleId: "player", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "128381920", handle: null, verified: true }] },
      { id: "identity-mira", displayName: "Mira", roleId: "viewer", directGrants: [], photoUrl: null, links: [{ platform: "telegram", value: "998120144", handle: null, verified: true }] },
      { id: "identity-kira", displayName: "Kira", roleId: "player", directGrants: [], photoUrl: null, links: [{ platform: "password", value: "5b1c6e0a-2d4f-4a8e-9c3b-7e6f5d4c3b2a", handle: "kira@example.com", verified: false }] },
    ],
    candidates: [
      { platform: "telegram", platformUserId: "771246120", displayName: "Nikita", username: "nikita", email: null, photoUrl: null, status: "REQUESTED", firstSeenAt: "2026-09-14T17:20:00.000Z", lastSeenAt: "2026-09-14T18:10:00.000Z", requestedAt: "2026-09-14T18:10:00.000Z" },
      { platform: "password", platformUserId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", displayName: "Lena", username: null, email: "lena@example.com", photoUrl: null, status: "REQUESTED", firstSeenAt: "2026-09-15T20:05:00.000Z", lastSeenAt: "2026-09-15T20:06:00.000Z", requestedAt: "2026-09-15T20:06:00.000Z" },
      { platform: "telegram", platformUserId: "664120993", displayName: "Sasha", username: null, email: null, photoUrl: null, status: "OBSERVED", firstSeenAt: "2026-09-13T09:02:00.000Z", lastSeenAt: "2026-09-14T11:41:00.000Z", requestedAt: null },
    ],
    delivery: { "identity-alex": "ready", "identity-mira": "notifications_off", "identity-kira": "bot_unavailable" },
    subscriptions: {
      "minecraft.started": true, "minecraft.stopped": true, "factorio.started": true, "factorio.stopped": false,
      "invitation.broadcast": true, "invitation.direct": true,
    },
    // The demo account remembers what this browser chose; a ?palette= paints a visit without becoming the account's.
    appearance: { theme: "system", accent: DEFAULT_ACCENT, palette: rememberedPalette() },
    invitations: {
      "minecraft/minecraft-rostik-12345678": [
        { id: "invite-1", audience: "broadcast", status: "DELIVERED", recipientCount: null, targetCount: 2, successCount: 2, failureCount: 0, createdAt: "2026-09-14T17:55:00.000Z" },
      ],
    },
    backups: {
      "minecraft/minecraft-rostik-12345678": [
        { key: "worlds/minecraft-rostik-12345678/archives/20260914T173200Z", archiveName: "minecraft-rostik-12345678-20260914T173200Z.tar.zst", checksum: "8b4e3a7d24c09ea61de95cdb613cfb9bea802cff4cb67f2ed0a910832d96f231", generationId: "gen-c73b18ae5f0492d6817be30a4c95f2d1", sizeBytes: 184549376, storedAt: "2026-09-14T17:32:00.000Z", release: "1.2", releaseSource: "recorded" },
        { key: "worlds/minecraft-rostik-12345678/archives/20260912T221500Z", archiveName: "minecraft-rostik-12345678-20260912T221500Z.tar.zst", checksum: "294c47d3cbd1d52ed7117338b0e44a28d5ae53b9b0ad9f563172c8b4fbfd19cc", generationId: "gen-4a1f7c02e89b5d3641ca0e7852bd93f0", sizeBytes: 178257920, storedAt: "2026-09-12T22:15:00.000Z", release: "1.1", releaseSource: "ran" },
      ],
      "factorio/factorio": [
        { key: "worlds/factorio/archives/20260908T201100Z", archiveName: "factorio-20260908T201100Z.tar.zst", checksum: "5f2d0c7b9a1e4438ac6f05d2e7b3418c9d6a2f7e0b5c84913ad2e6f70b9c3d55", generationId: null, sizeBytes: 42991616, storedAt: "2026-09-08T20:11:00.000Z", release: null, releaseSource: null },
      ],
    },
    console: {
      "minecraft/minecraft-rostik-12345678": [
        { id: "console-2", at: "2026-09-14T18:41:12.000Z", identityId: "identity-alex", displayName: "Alex", agent: null, worldId: "minecraft-rostik-12345678", command: "time set day", status: "succeeded", output: "Set the time to 1000" },
        { id: "console-1", at: "2026-09-14T18:40:03.000Z", identityId: "identity-owner", displayName: "DrArzter", agent: null, worldId: "minecraft-rostik-12345678", command: "list", status: "succeeded", output: "There are 3 of a max of 20 players online: Alex, Mira, Kira" },
      ],
    },
    whitelists: {
      "minecraft/minecraft-rostik-12345678": { names: ["DrArzter", "Alex", "Mira", "Kira"], updatedAt: "2026-09-14T18:20:00.000Z", updatedBy: "DrArzter" },
    },
    serverWhitelists: {
      "minecraft/minecraft-creative-5e1c9a07": ["DrArzter", "Mira"],
    },
    worldLogs: {},
    conversations: {},
    configEdits: {
      // The release's claims.toml has changed since this edit started from it.
      "minecraft/minecraft-rostik-12345678": {
        "config/claims.toml": { text: "[claims]\nmax_chunks = 200\nallow_pvp = false\n", base: "a-release-digest-the-release-has-since-replaced", updatedAt: "2026-11-20T19:05:00.000Z", updatedBy: "DrArzter" },
      },
    },
    scheduled: [],
    progress: {},
    counter: 0,
  };
}
