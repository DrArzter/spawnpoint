import { t } from "../i18n";

// What each capability the feature flags switch is called on the Settings page
// (ADR-0127). A name the API sends and this table lacks shows as it is.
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
