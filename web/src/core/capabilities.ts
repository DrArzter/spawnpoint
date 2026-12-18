import { t } from "../i18n";

// What each capability the feature flags switch is called on the Settings page,
// what it does and what switching it off takes away (ADR-0127). A name the API
// sends and these tables lack shows as it is, with no text.
const NAMES: Readonly<Record<string, string>> = {
  releaseManifest: t("capability.releaseManifest"),
  hostMetrics: t("capability.hostMetrics"),
  worldMetrics: t("capability.worldMetrics"),
  invitations: t("capability.invitations"),
  clientPacks: t("capability.clientPacks"),
  backups: t("capability.backups"),
  worldLifecycle: t("capability.worldLifecycle"),
  accessManagement: t("capability.accessManagement"),
  accessInvitations: t("capability.accessInvitations"),
  consoleGateway: t("capability.consoleGateway"),
  gameSettings: t("capability.gameSettings"),
  releaseFiles: t("capability.releaseFiles"),
  releaseDiff: t("capability.releaseDiff"),
  backupDownloads: t("capability.backupDownloads"),
  whitelist: t("capability.whitelist"),
  configFiles: t("capability.configFiles"),
  worldLog: t("capability.worldLog"),
  assistant: t("capability.assistant"),
  releaseBuilds: t("capability.releaseBuilds"),
  presetCreation: t("capability.presetCreation"),
  presetDeletion: t("capability.presetDeletion"),
  releasePromotion: t("capability.releasePromotion"),
  operationProgress: t("capability.operationProgress"),
  hostDeletion: t("capability.hostDeletion"),
  spend: t("capability.spend"),
};

export function capabilityName(id: string): string {
  return NAMES[id] ?? id;
}

const ABOUT: Readonly<Record<string, string>> = {
  releaseManifest: t("capability.releaseManifestAbout"),
  hostMetrics: t("capability.hostMetricsAbout"),
  worldMetrics: t("capability.worldMetricsAbout"),
  invitations: t("capability.invitationsAbout"),
  clientPacks: t("capability.clientPacksAbout"),
  backups: t("capability.backupsAbout"),
  worldLifecycle: t("capability.worldLifecycleAbout"),
  accessManagement: t("capability.accessManagementAbout"),
  accessInvitations: t("capability.accessInvitationsAbout"),
  consoleGateway: t("capability.consoleGatewayAbout"),
  gameSettings: t("capability.gameSettingsAbout"),
  releaseFiles: t("capability.releaseFilesAbout"),
  releaseDiff: t("capability.releaseDiffAbout"),
  backupDownloads: t("capability.backupDownloadsAbout"),
  whitelist: t("capability.whitelistAbout"),
  configFiles: t("capability.configFilesAbout"),
  worldLog: t("capability.worldLogAbout"),
  assistant: t("capability.assistantAbout"),
  releaseBuilds: t("capability.releaseBuildsAbout"),
  presetCreation: t("capability.presetCreationAbout"),
  presetDeletion: t("capability.presetDeletionAbout"),
  releasePromotion: t("capability.releasePromotionAbout"),
  operationProgress: t("capability.operationProgressAbout"),
  hostDeletion: t("capability.hostDeletionAbout"),
  spend: t("capability.spendAbout"),
};

const WHEN_OFF: Readonly<Record<string, string>> = {
  releaseManifest: t("capability.releaseManifestOff"),
  hostMetrics: t("capability.hostMetricsOff"),
  worldMetrics: t("capability.worldMetricsOff"),
  invitations: t("capability.invitationsOff"),
  clientPacks: t("capability.clientPacksOff"),
  backups: t("capability.backupsOff"),
  worldLifecycle: t("capability.worldLifecycleOff"),
  accessManagement: t("capability.accessManagementOff"),
  accessInvitations: t("capability.accessInvitationsOff"),
  consoleGateway: t("capability.consoleGatewayOff"),
  gameSettings: t("capability.gameSettingsOff"),
  releaseFiles: t("capability.releaseFilesOff"),
  releaseDiff: t("capability.releaseDiffOff"),
  backupDownloads: t("capability.backupDownloadsOff"),
  whitelist: t("capability.whitelistOff"),
  configFiles: t("capability.configFilesOff"),
  worldLog: t("capability.worldLogOff"),
  assistant: t("capability.assistantOff"),
  releaseBuilds: t("capability.releaseBuildsOff"),
  presetCreation: t("capability.presetCreationOff"),
  presetDeletion: t("capability.presetDeletionOff"),
  releasePromotion: t("capability.releasePromotionOff"),
  operationProgress: t("capability.operationProgressOff"),
  hostDeletion: t("capability.hostDeletionOff"),
  spend: t("capability.spendOff"),
};

/** One line: what the capability does. */
export function capabilityAbout(id: string): string | null {
  return ABOUT[id] ?? null;
}

/** What a person loses while the capability is off. */
export function capabilityWhenOff(id: string): string | null {
  return WHEN_OFF[id] ?? null;
}
