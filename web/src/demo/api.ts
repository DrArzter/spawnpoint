import { ApiError, type AccessInvitation, type AssistantModel, type AccessRoleDraft, type AuthState, type MetricRange, type ReleaseModQuery, type ReleasePackName, type SpawnpointApi } from "../api/contract";
import { demoSession } from "./data";
import { UNREACHABLE } from "../api/error-text";
import { clearDemoFlag, demoFailure, demoLatency, demoSignedOut, type DemoFailureCall } from "./flag";
import * as store from "./store";
import { demoSpend } from "./spend";
import { demoCapabilities, demoFlags, saveDemoFlags } from "./feature-flags";

/** Calls `changed` when `read` returns something other than at the last call; the first call only remembers. */
export function changeWatcher(read: () => string, changed: () => void): () => void {
  let last: string | null = null;
  return () => {
    const next = read();
    if (last !== null && next !== last) changed();
    last = next;
  };
}

let accessInvitations: AccessInvitation[] = [];
// The first snapshot is a boot answer; every one after it is a refresh.
let snapshotServed = false;

// What the session says now: the picture the person set in this demo.
function signedIn() {
  return { ...demoSession, capabilities: demoCapabilities(), profile: { ...demoSession.profile, photoUrl: store.avatar() } };
}

// A call the URL asked to fail answers as the API would (see demoFailure).
function failWhenAsked(call: DemoFailureCall, role: string): void {
  const kind = demoFailure(call);
  if (kind === "forbidden") throw new ApiError("forbidden", `Your role cannot ${role}.`, { status: 403, code: "forbidden" });
  if (kind === "unavailable") throw new ApiError("unavailable", UNREACHABLE, { status: 503 });
}

// The demo is a transport, not a second panel: it implements the same contract
// the live API does, so every screen, every error path and every navigation is
// the shipped one. Only the data underneath is swapped.
export const demoApi: SpawnpointApi = {
  async requestReleaseBuild(gameId, presetId, profileDigest, retryRelease) {
    await demoLatency();
    return store.buildRelease(gameId, presetId, profileDigest, retryRelease);
  },
  async restoreSession(): Promise<AuthState> {
    await demoLatency("boot");
    return demoSignedOut() ? { status: "signed-out" } : { status: "authenticated", session: signedIn() };
  },

  async loadLoginOptions() {
    await demoLatency();
    return { providers: ["password" as const, "telegram" as const, "google" as const], selfRegistration: ["password" as const], emailActions: true };
  },

  async exchangeTelegramOidc(): Promise<AuthState> {
    await demoLatency();
    return { status: "authenticated", session: signedIn() };
  },

  async exchangeGoogleOidc(): Promise<AuthState> {
    await demoLatency();
    return { status: "authenticated", session: signedIn() };
  },

  // The demo answers every way in with its one signed-in owner: the point is
  // to explore the console, not to prove a password.
  async signInWithPassword(): Promise<AuthState> {
    await demoLatency();
    return { status: "authenticated", session: signedIn() };
  },

  async registerWithPassword(email: string) {
    await demoLatency();
    return { result: "verification_sent" as const, email };
  },

  async resendEmailVerification(): Promise<void> {
    await demoLatency();
  },

  async verifyEmail(): Promise<AuthState> {
    await demoLatency();
    return { status: "authenticated", session: signedIn() };
  },

  async requestPasswordReset(): Promise<void> {
    await demoLatency();
  },

  async resetPassword(): Promise<void> {
    await demoLatency();
  },

  async revokeSession(): Promise<void> {
    clearDemoFlag();
  },

  async loadLinkedAccounts() {
    await demoLatency();
    return {
      passwordManagementAvailable: true,
      linkableProviders: ["telegram", "google"],
      accounts: [
        { provider: "telegram", subject: "100000001", displayName: "Demo owner", username: "demo_owner", email: null, photoUrl: null, verified: true },
        { provider: "password", subject: "demo-password", displayName: "Demo owner", username: null, email: "owner@example.com", photoUrl: null, verified: true },
      ],
    };
  },

  async linkTelegram(): Promise<void> {
    await demoLatency();
  },

  async linkGoogle(): Promise<void> {
    await demoLatency();
  },

  async linkPassword(): Promise<void> {
    await demoLatency();
  },

  async changePassword(): Promise<void> {
    await demoLatency();
  },

  async uploadAvatar(image: string): Promise<string> {
    await demoLatency();
    return store.setAvatar(image);
  },

  async removeAvatar(): Promise<void> {
    await demoLatency();
    store.clearAvatar();
  },

  async requestAccess(): Promise<void> {
    await demoLatency();
  },

  async checkAccessInvitation() {
    await demoLatency();
    const directory = store.roles();
    return { valid: true, email: accessInvitations[0]?.deliveryEmail ?? null, inviterName: "Demo owner", roleName: directory.roles.find((role) => role.id === directory.defaultRoleId)?.name ?? null };
  },
  async redeemAccessInvitation(): Promise<void> { await demoLatency(); },
  async requestAccessInvitationProof(): Promise<void> { await demoLatency(); },
  async loadAccessInvitations() { await demoLatency(); return accessInvitations; },
  async createAccessInvitation(email: string | null) {
    await demoLatency();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const delivery = email === null ? "not_requested" as const : "sent" as const;
    accessInvitations = [{ id, status: "PENDING", createdAt, expiresAt, usedAt: null, delivery, deliveryEmail: email }, ...accessInvitations];
    return { id, url: `${window.location.origin}/?demo#/join?token=${"d".repeat(43)}`, createdAt, expiresAt, delivery };
  },
  async revokeAccessInvitation(id: string): Promise<void> {
    await demoLatency();
    accessInvitations = accessInvitations.map((invitation) => invitation.id === id ? { ...invitation, status: "REVOKED" } : invitation);
  },

  async loadAccessCandidates() {
    await demoLatency();
    return store.candidates();
  },

  async approveAccessCandidate(platform: string, platformUserId: string, roleId?: string) {
    await demoLatency();
    return store.approveCandidate(platform, platformUserId, roleId);
  },

  async dismissAccessCandidate(platform: string, platformUserId: string) {
    await demoLatency();
    store.dismissCandidate(platform, platformUserId);
  },

  async loadAccessIdentities() {
    await demoLatency();
    return store.identities();
  },

  async loadAccessRoles() {
    await demoLatency();
    return store.roles();
  },

  async createAccessRole(id: string, draft: AccessRoleDraft) {
    await demoLatency();
    return store.createRole(id, draft);
  },

  async updateAccessRole(roleId: string, draft: AccessRoleDraft, version: number) {
    await demoLatency();
    return store.updateRole(roleId, draft, version);
  },

  async deleteAccessRole(roleId: string, version: number) {
    await demoLatency();
    store.deleteRole(roleId, version);
  },

  async updateDefaultRole(roleId: string) {
    await demoLatency();
    return store.setDefaultRole(roleId);
  },

  async updateIdentityRole(identityId: string, roleId: string) {
    await demoLatency();
    store.setIdentityRole(identityId, roleId);
  },

  async deleteIdentity(identityId: string) {
    await demoLatency();
    store.deleteIdentity(identityId);
  },

  async loadControlPlane() {
    await demoLatency(snapshotServed ? "call" : "boot");
    snapshotServed = true;
    failWhenAsked("worlds", "view server status");
    return store.snapshot();
  },

  // As the socket does: a message only when the backend's state changed.
  subscribeControlPlane(onInvalidated) {
    const watch = changeWatcher(() => JSON.stringify(store.snapshot()), onInvalidated);
    const timer = window.setInterval(watch, 1_000);
    return () => window.clearInterval(timer);
  },

  async requestSessionOperation(gameId: string, worldId: string, action) {
    await demoLatency();
    return action === "start" ? store.startSession(gameId, worldId) : store.stopSession(gameId, worldId);
  },

  async requestWorldLifecycle(gameId: string, worldId: string, action, backupKey?: string, release?: string) {
    await demoLatency();
    return store.worldLifecycle(gameId, worldId, action, backupKey, release);
  },

  async requestHostDeletion(instanceId: string, snapshot: boolean) {
    await demoLatency();
    return store.deleteHost(instanceId, snapshot);
  },

  async requestPromotion(gameId: string, worldId: string, release: string) {
    await demoLatency();
    return store.promoteWorld(gameId, worldId, release);
  },

  async loadGameVersions(gameId: string, field: string, values: Readonly<Record<string, string>>) {
    await demoLatency();
    failWhenAsked("versions", "list versions");
    return store.gameVersions(gameId, field, values);
  },

  async requestCreatePreset(gameId: string, draft) {
    await demoLatency();
    return store.createPreset(gameId, draft);
  },

  async loadModCollection(gameId: string, link: string) {
    await demoLatency();
    failWhenAsked("collections", "read the collection");
    return store.modCollection(gameId, link);
  },

  async loadModChanges(gameId: string, presetId: string) {
    await demoLatency();
    failWhenAsked("collections", "check the mods");
    return store.modChanges(gameId, presetId);
  },

  async requestPresetDeletion(gameId: string, presetId: string) {
    await demoLatency();
    store.deletePreset(gameId, presetId);
  },

  async requestCreateWorld(gameId: string, presetId: string, displayName: string, release: string, placement: "configured" | "fleet", connectivity: "zerotier" | "raw" | "route53", auth?: "game" | "external") {
    await demoLatency();
    return store.createWorld(gameId, presetId, displayName, release, placement, connectivity, auth);
  },

  async requestUpdateWorldSettings(gameId: string, worldId: string, placement: "configured" | "fleet", connectivity: "zerotier" | "raw" | "route53", auth?: "game" | "external", market?: "spot" | "on-demand") {
    await demoLatency();
    store.updateWorldSettings(gameId, worldId, placement, connectivity, auth, market);
  },

  async requestPackDownload(gameId: string, worldId: string) {
    await demoLatency();
    return store.packLink(gameId, worldId);
  },

  async loadBackups(gameId: string, worldId: string) {
    await demoLatency();
    failWhenAsked("backups", "read backups");
    return store.backups(gameId, worldId);
  },

  async requestBackupDownload(gameId: string, worldId: string, key: string) {
    await demoLatency();
    return store.backupLink(gameId, worldId, key);
  },

  async updateGameSettings(gameId: string, worldId: string, values) {
    await demoLatency();
    return store.updateGameSettings(gameId, worldId, values);
  },

  async loadWhitelist(gameId: string, worldId: string) {
    await demoLatency();
    return store.whitelist(gameId, worldId);
  },

  async updateWhitelist(gameId: string, worldId: string, names: readonly string[]) {
    await demoLatency();
    return store.updateWhitelist(gameId, worldId, names);
  },

  async loadConfigFiles(gameId: string, worldId: string) {
    await demoLatency();
    return store.configFiles(gameId, worldId);
  },

  async loadConfigFile(gameId: string, worldId: string, path: string) {
    await demoLatency();
    return store.configFile(gameId, worldId, path);
  },

  async saveConfigFile(gameId: string, worldId: string, path: string, text: string, expectedSha256: string | null) {
    await demoLatency();
    return store.saveConfigFile(gameId, worldId, path, text, expectedSha256);
  },

  async resetConfigFile(gameId: string, worldId: string, path: string, expected: string | null) {
    await demoLatency();
    store.resetConfigFile(gameId, worldId, path, expected);
  },

  async requestWorldLog(gameId: string, worldId: string) {
    await demoLatency();
    return store.requestWorldLog(gameId, worldId);
  },

  async loadWorldLog(gameId: string, worldId: string, readId: string) {
    await demoLatency();
    return store.worldLog(gameId, worldId, readId);
  },

  async listConversations() {
    await demoLatency();
    return store.listConversations();
  },

  async startConversation(model: AssistantModel, message: string) {
    await demoLatency();
    return store.startConversation(model, message);
  },

  async loadConversation(conversationId: string) {
    await demoLatency();
    return store.conversation(conversationId);
  },

  async sendMessage(conversationId: string, model: AssistantModel, message: string) {
    await demoLatency();
    return store.sendMessage(conversationId, model, message);
  },

  async decideProposal(conversationId: string, proposalId: string, decision: "apply" | "reject") {
    await demoLatency();
    return store.decideProposal(conversationId, proposalId, decision);
  },

  async loadReleaseMods(gameId: string, presetId: string, release: string, query: ReleaseModQuery) {
    await demoLatency();
    return store.releaseModPage(gameId, presetId, release, query);
  },

  async loadReleaseDiff(gameId: string, presetId: string, release: string, from: string | null) {
    await demoLatency();
    return store.releaseDiff(gameId, presetId, release, from);
  },

  async requestModDownload(gameId: string, presetId: string, release: string, sha256: string) {
    await demoLatency();
    return store.modLink(gameId, presetId, release, sha256);
  },

  async requestReleasePack(gameId: string, presetId: string, release: string, pack: ReleasePackName) {
    await demoLatency();
    return store.releasePackLink(gameId, presetId, release, pack);
  },

  async loadWorldMetrics(gameId: string, worldId: string, range: MetricRange) {
    await demoLatency();
    return store.worldMetrics(gameId, worldId, range);
  },

  async loadSpend() {
    await demoLatency();
    failWhenAsked("spend", "see spend");
    return demoSpend();
  },

  async loadFlags() {
    await demoLatency();
    return demoFlags();
  },

  async saveFlags(off: readonly string[]) {
    await demoLatency();
    return saveDemoFlags(off);
  },

  async loadCapabilities() {
    await demoLatency();
    return demoCapabilities();
  },

  async loadOperationProgress(gameId: string, worldId: string, operationId: string) {
    await demoLatency();
    return store.operationProgress(gameId, worldId, operationId);
  },

  async loadConsole(gameId: string, worldId: string) {
    await demoLatency();
    return store.consoleHistory(gameId, worldId);
  },

  async runConsoleCommand(gameId: string, worldId: string, command: string) {
    await demoLatency();
    return store.runConsoleCommand(gameId, worldId, command);
  },

  async loadInvitationRecipients() {
    await demoLatency();
    return store.recipients();
  },

  async loadInvitationHistory(gameId: string, worldId: string) {
    await demoLatency();
    return store.invitations(gameId, worldId);
  },

  async sendInvitation(gameId: string, worldId: string, audience, recipientIdentityIds) {
    await demoLatency();
    store.sendInvitation(gameId, worldId, audience, recipientIdentityIds);
  },

  async loadSubscriptions() {
    await demoLatency();
    return store.subscriptions();
  },

  async updateSubscriptions(subscriptions) {
    await demoLatency();
    return store.setSubscriptions(subscriptions);
  },

  async loadAppearance() {
    await demoLatency();
    return store.appearance();
  },

  async updateAppearance(appearance) {
    await demoLatency();
    return store.setAppearance(appearance);
  },

  async loadInbox() {
    await demoLatency();
    return store.inbox();
  },

  async markInboxRead(request) {
    await demoLatency();
    store.markInboxRead(request);
  },
};
