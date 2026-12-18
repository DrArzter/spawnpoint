import { t } from "../i18n";

// What each capability the feature flags switch is called on the Settings page,
// what it does and what switching it off takes away (ADR-0127). A name the API
// sends and this table lacks shows as it is, with no text.
const TEXT: Readonly<Record<string, readonly [name: string, about: string, whenOff: string]>> = {
  releaseManifest: [t("capability.releaseManifest"), t("capability.releaseManifestAbout"), t("capability.releaseManifestOff")],
  hostMetrics: [t("capability.hostMetrics"), t("capability.hostMetricsAbout"), t("capability.hostMetricsOff")],
  worldMetrics: [t("capability.worldMetrics"), t("capability.worldMetricsAbout"), t("capability.worldMetricsOff")],
  invitations: [t("capability.invitations"), t("capability.invitationsAbout"), t("capability.invitationsOff")],
  clientPacks: [t("capability.clientPacks"), t("capability.clientPacksAbout"), t("capability.clientPacksOff")],
  backups: [t("capability.backups"), t("capability.backupsAbout"), t("capability.backupsOff")],
  worldLifecycle: [t("capability.worldLifecycle"), t("capability.worldLifecycleAbout"), t("capability.worldLifecycleOff")],
  accessManagement: [t("capability.accessManagement"), t("capability.accessManagementAbout"), t("capability.accessManagementOff")],
  accessInvitations: [t("capability.accessInvitations"), t("capability.accessInvitationsAbout"), t("capability.accessInvitationsOff")],
  consoleGateway: [t("capability.consoleGateway"), t("capability.consoleGatewayAbout"), t("capability.consoleGatewayOff")],
  gameSettings: [t("capability.gameSettings"), t("capability.gameSettingsAbout"), t("capability.gameSettingsOff")],
  releaseFiles: [t("capability.releaseFiles"), t("capability.releaseFilesAbout"), t("capability.releaseFilesOff")],
  releaseDiff: [t("capability.releaseDiff"), t("capability.releaseDiffAbout"), t("capability.releaseDiffOff")],
  backupDownloads: [t("capability.backupDownloads"), t("capability.backupDownloadsAbout"), t("capability.backupDownloadsOff")],
  whitelist: [t("capability.whitelist"), t("capability.whitelistAbout"), t("capability.whitelistOff")],
  configFiles: [t("capability.configFiles"), t("capability.configFilesAbout"), t("capability.configFilesOff")],
  worldLog: [t("capability.worldLog"), t("capability.worldLogAbout"), t("capability.worldLogOff")],
  assistant: [t("capability.assistant"), t("capability.assistantAbout"), t("capability.assistantOff")],
  releaseBuilds: [t("capability.releaseBuilds"), t("capability.releaseBuildsAbout"), t("capability.releaseBuildsOff")],
  presetCreation: [t("capability.presetCreation"), t("capability.presetCreationAbout"), t("capability.presetCreationOff")],
  presetDeletion: [t("capability.presetDeletion"), t("capability.presetDeletionAbout"), t("capability.presetDeletionOff")],
  releasePromotion: [t("capability.releasePromotion"), t("capability.releasePromotionAbout"), t("capability.releasePromotionOff")],
  operationProgress: [t("capability.operationProgress"), t("capability.operationProgressAbout"), t("capability.operationProgressOff")],
  hostDeletion: [t("capability.hostDeletion"), t("capability.hostDeletionAbout"), t("capability.hostDeletionOff")],
  spend: [t("capability.spend"), t("capability.spendAbout"), t("capability.spendOff")],
};

export function capabilityName(id: string): string {
  return TEXT[id]?.[0] ?? id;
}

export function capabilityAbout(id: string): string | null {
  return TEXT[id]?.[1] ?? null;
}

export function capabilityWhenOff(id: string): string | null {
  return TEXT[id]?.[2] ?? null;
}
