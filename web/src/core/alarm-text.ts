import { t } from "../i18n";

/*
 * What a CloudWatch alarm is about, in the reader's words. The router passes
 * the alarm's AWS name and state; an alarm not named here keeps that name.
 */

/** One alarm, explained: its problem as a phrase, what it means, what to do, and where in AWS to look. */
export type AlarmGuide = Readonly<{ problem: string; meaning: string; steps: string; where: string | null }>;

type Guide = () => AlarmGuide;

const log = (name: string) => `/aws/lambda/${name}`;

const NAMED: Readonly<Record<string, Guide>> = {
  "spawnpoint-egress": () => ({ problem: t("alarm.egress"), meaning: t("alarm.egressMeaning"), steps: t("alarm.egressSteps"), where: "CloudWatch · AWS/EC2 NetworkOut" }),
  "spawnpoint-control-plane-subscriptions-errors": () => ({ problem: t("alarm.panelReloadFailed"), meaning: t("alarm.panelReloadMeaning"), steps: t("alarm.panelReloadSteps"), where: log("spawnpoint-control-plane-subscriptions") }),
  "spawnpoint-panel-stream-failures": () => ({ problem: t("alarm.panelUpdatesLost"), meaning: t("alarm.panelLostMeaning"), steps: t("alarm.panelLostSteps"), where: `SQS · spawnpoint-panel-stream-failures, ${log("spawnpoint-control-plane-subscriptions")}` }),
  "spawnpoint-panel-stream-iterator-age": () => ({ problem: t("alarm.panelUpdatesSlow"), meaning: t("alarm.panelSlowMeaning"), steps: t("alarm.panelSlowSteps"), where: log("spawnpoint-control-plane-subscriptions") }),
  "spawnpoint-notification-router-errors": () => ({ problem: t("alarm.notificationsLost"), meaning: t("alarm.notificationsMeaning"), steps: t("alarm.notificationsSteps"), where: log("spawnpoint-notification-router") }),
  "spawnpoint-backup-retention-failed": () => ({ problem: t("alarm.backupCleanupFailed"), meaning: t("alarm.backupCleanupMeaning"), steps: t("alarm.backupCleanupSteps"), where: log("spawnpoint-backup-retention") }),
  "spawnpoint-fleet-sweep-failed": () => ({ problem: t("alarm.hostCheckFailed"), meaning: t("alarm.hostCheckMeaning"), steps: t("alarm.hostCheckSteps"), where: log("spawnpoint-fleet-sweeper") }),
  "spawnpoint-release-reconciler-dangerous-diff": () => ({ problem: t("alarm.releasePointsToMissing"), meaning: t("alarm.releaseDiffMeaning"), steps: t("alarm.releaseDiffSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-reconciler-missing-object": () => ({ problem: t("alarm.releaseFileMissing"), meaning: t("alarm.releaseFileMeaning"), steps: t("alarm.releaseFileSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-reconciler-run-failed": () => ({ problem: t("alarm.releaseCheckNotRun"), meaning: t("alarm.releaseNotRunMeaning"), steps: t("alarm.releaseNotRunSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-reconciler-incomplete": () => ({ problem: t("alarm.releaseCheckIncomplete"), meaning: t("alarm.releasePartialMeaning"), steps: t("alarm.releasePartialSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-reconciler-sweep-failed": () => ({ problem: t("alarm.releaseCleanupFailed"), meaning: t("alarm.releaseCleanupMeaning"), steps: t("alarm.releaseCleanupSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-reconciler-errors": () => ({ problem: t("alarm.releaseCheckError"), meaning: t("alarm.releaseErrorMeaning"), steps: t("alarm.releaseErrorSteps"), where: log("spawnpoint-release-reconciler") }),
  "spawnpoint-release-retirement-errors": () => ({ problem: t("alarm.releaseRetireError"), meaning: t("alarm.releaseRetireMeaning"), steps: t("alarm.releaseRetireSteps"), where: log("spawnpoint-release-retirement") }),
  "spawnpoint-session-volume-survived": () => ({ problem: t("alarm.diskLeftBehind"), meaning: t("alarm.diskLeftMeaning"), steps: t("alarm.diskLeftSteps"), where: log("spawnpoint-session-volume-sweeper") }),
  "spawnpoint-spot-interruption-failed": () => ({ problem: t("alarm.reclaimNotHandled"), meaning: t("alarm.reclaimMeaning"), steps: t("alarm.reclaimSteps"), where: log("spawnpoint-spot-interruption") }),
  "spawnpoint-running-hours": () => ({ problem: t("alarm.hostRunningLong"), meaning: t("alarm.hostLongMeaning"), steps: t("alarm.hostLongSteps"), where: null }),
};

type Workflow = Readonly<{ failed: () => string; slow: () => string; meaning: () => string; steps: () => string }>;

/** A Step Functions alarm is `spawnpoint-<machine>[-v2]-<failed|timed-out>`: one phrase for each outcome. */
const WORKFLOWS: Readonly<Record<string, Workflow>> = {
  "start-server": { failed: () => t("alarm.worldStartFailed"), slow: () => t("alarm.worldStartSlow"), meaning: () => t("alarm.worldStartMeaning"), steps: () => t("alarm.worldStartSteps") },
  "stop-server": { failed: () => t("alarm.worldStopFailed"), slow: () => t("alarm.worldStopSlow"), meaning: () => t("alarm.worldStopMeaning"), steps: () => t("alarm.worldStopSteps") },
  "drain-host": { failed: () => t("alarm.hostDrainFailed"), slow: () => t("alarm.hostDrainSlow"), meaning: () => t("alarm.hostDrainMeaning"), steps: () => t("alarm.hostDrainSteps") },
  "idle-watchdog": { failed: () => t("alarm.idleCheckFailed"), slow: () => t("alarm.idleCheckSlow"), meaning: () => t("alarm.idleCheckMeaning"), steps: () => t("alarm.idleCheckSteps") },
  "world-lifecycle": { failed: () => t("alarm.worldChangeFailed"), slow: () => t("alarm.worldChangeSlow"), meaning: () => t("alarm.worldChangeMeaning"), steps: () => t("alarm.worldChangeSteps") },
};

/** The alarm explained, or null for an alarm this panel does not know. */
export function alarmGuide(name: string): AlarmGuide | null {
  const named = NAMED[name];
  if (named) return named();
  const workflow = /^(spawnpoint-(.+?)(?:-v2)?)-(failed|timed-out)$/.exec(name);
  const flow = workflow ? WORKFLOWS[workflow[2]] : undefined;
  if (!workflow || !flow) return null;
  const machine = name.slice(0, name.length - workflow[3].length - 1);
  return { problem: workflow[3] === "failed" ? flow.failed() : flow.slow(), meaning: flow.meaning(), steps: flow.steps(), where: `Step Functions · ${machine}` };
}

/** What the alarm watches for, or null for an alarm this panel does not know. */
export function alarmProblem(name: string): string | null {
  return alarmGuide(name)?.problem ?? null;
}

export type AlarmState = "raised" | "resolved" | "noData";

/** CloudWatch's state as the reader says it. */
export function alarmState(state: string): AlarmState {
  if (state === "ALARM") return "raised";
  if (state === "OK") return "resolved";
  return "noData";
}

/** The word for a state, as the drawer's status names it. */
export function alarmStateLabel(state: AlarmState): string {
  if (state === "raised") return t("alarm.raised");
  if (state === "resolved") return t("alarm.resolved");
  return t("alarm.noData");
}

/** The sentence for an alarm's change of state: raised, resolved, or waiting for data. */
export function alarmText(name: string, state: string): string {
  const problem = alarmProblem(name);
  if (problem === null) return t("notification.alarmsStateChanged", { alarm: name, state });
  const said = alarmState(state);
  if (said === "raised") return t("notification.alarmRaised", { problem });
  if (said === "resolved") return t("notification.alarmResolved", { problem });
  return t("notification.alarmNoData", { problem });
}
