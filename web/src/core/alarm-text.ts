import { t } from "../i18n";

/*
 * What a CloudWatch alarm is about, in the reader's words. The router passes
 * the alarm's AWS name and state; an alarm not named here keeps that name.
 */

type Problem = () => string;

const NAMED: Readonly<Record<string, Problem>> = {
  "spawnpoint-egress": () => t("alarm.egress"),
  "spawnpoint-control-plane-subscriptions-errors": () => t("alarm.panelReloadFailed"),
  "spawnpoint-panel-stream-failures": () => t("alarm.panelUpdatesLost"),
  "spawnpoint-panel-stream-iterator-age": () => t("alarm.panelUpdatesSlow"),
  "spawnpoint-notification-router-errors": () => t("alarm.notificationsLost"),
  "spawnpoint-backup-retention-failed": () => t("alarm.backupCleanupFailed"),
  "spawnpoint-fleet-sweep-failed": () => t("alarm.hostCheckFailed"),
  "spawnpoint-release-reconciler-dangerous-diff": () => t("alarm.releasePointsToMissing"),
  "spawnpoint-release-reconciler-missing-object": () => t("alarm.releaseFileMissing"),
  "spawnpoint-release-reconciler-run-failed": () => t("alarm.releaseCheckNotRun"),
  "spawnpoint-release-reconciler-incomplete": () => t("alarm.releaseCheckIncomplete"),
  "spawnpoint-release-reconciler-sweep-failed": () => t("alarm.releaseCleanupFailed"),
  "spawnpoint-release-reconciler-errors": () => t("alarm.releaseCheckError"),
  "spawnpoint-release-retirement-errors": () => t("alarm.releaseRetireError"),
  "spawnpoint-session-volume-survived": () => t("alarm.diskLeftBehind"),
  "spawnpoint-spot-interruption-failed": () => t("alarm.reclaimNotHandled"),
  "spawnpoint-running-hours": () => t("alarm.hostRunningLong"),
};

/** A Step Functions alarm is `spawnpoint-<machine>[-v2]-<failed|timed-out>`: one phrase for each outcome. */
const WORKFLOWS: Readonly<Record<string, Readonly<{ failed: Problem; slow: Problem }>>> = {
  "start-server": { failed: () => t("alarm.worldStartFailed"), slow: () => t("alarm.worldStartSlow") },
  "stop-server": { failed: () => t("alarm.worldStopFailed"), slow: () => t("alarm.worldStopSlow") },
  "drain-host": { failed: () => t("alarm.hostDrainFailed"), slow: () => t("alarm.hostDrainSlow") },
  "idle-watchdog": { failed: () => t("alarm.idleCheckFailed"), slow: () => t("alarm.idleCheckSlow") },
  "world-lifecycle": { failed: () => t("alarm.worldChangeFailed"), slow: () => t("alarm.worldChangeSlow") },
};

/** What the alarm watches for, or null for an alarm this panel does not know. */
export function alarmProblem(name: string): string | null {
  const named = NAMED[name];
  if (named) return named();
  const workflow = /^spawnpoint-(.+?)(?:-v2)?-(failed|timed-out)$/.exec(name);
  const phrases = workflow ? WORKFLOWS[workflow[1]] : undefined;
  if (!workflow || !phrases) return null;
  return workflow[2] === "failed" ? phrases.failed() : phrases.slow();
}

/** The sentence for an alarm's change of state: raised, resolved, or waiting for data. */
export function alarmText(name: string, state: string): string {
  const problem = alarmProblem(name);
  if (problem === null) return t("notification.alarmsStateChanged", { alarm: name, state });
  if (state === "ALARM") return t("notification.alarmRaised", { problem });
  if (state === "OK") return t("notification.alarmResolved", { problem });
  return t("notification.alarmNoData", { problem });
}
