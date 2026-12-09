import type { InboxEntry, NotificationSeverity } from "../api/contract";
import type { StatusDescriptor } from "./status";
import { t } from "../i18n";
import { alarmText } from "./alarm-text";

/*
 * An inbox entry's words (ADR-0113). The router stores a topic's message id and
 * its arguments; the panel words them in the reader's language. Each message is
 * named here once, so the catalogue's test sees it used.
 */

type Args = Readonly<Record<string, string>>;

const MESSAGES: Readonly<Record<string, (args: Args, world: string) => string>> = {
  "notification.worldsStarting": (_, world) => t("notification.worldsStarting", { world }),
  "notification.worldsStarted": (_, world) => t("notification.worldsStarted", { world }),
  "notification.worldsStartFailed": (_, world) => t("notification.worldsStartFailed", { world }),
  "notification.worldsMoving": (_, world) => t("notification.worldsMoving", { world }),
  "notification.worldsMoved": (_, world) => t("notification.worldsMoved", { world }),
  "notification.worldsMoveFailed": (_, world) => t("notification.worldsMoveFailed", { world }),
  "notification.worldsStoppedIdle": (_, world) => t("notification.worldsStoppedIdle", { world }),
  "notification.worldsStoppedSessionCap": (_, world) => t("notification.worldsStoppedSessionCap", { world }),
  "notification.worldsStopCancelled": (_, world) => t("notification.worldsStopCancelled", { world }),
  "notification.worldsStopFailed": (_, world) => t("notification.worldsStopFailed", { world }),
  "notification.worldsHostActivityUnknown": (_, world) => t("notification.worldsHostActivityUnknown", { world }),
  "notification.worldsWatchdogFailed": (_, world) => t("notification.worldsWatchdogFailed", { world }),
  "notification.worldsInvitedYou": (args, world) => t("notification.worldsInvitedYou", { sender: args.sender ?? "", world, gameName: args.gameName ?? "" }),
  "notification.worldsInvitedEveryone": (args, world) => t("notification.worldsInvitedEveryone", { sender: args.sender ?? "", world, gameName: args.gameName ?? "" }),
  "notification.hostsDrainFailed": (args) => t("notification.hostsDrainFailed", { host: args.host ?? "" }),
  "notification.releasesPromoting": (args) => t("notification.releasesPromoting", { release: args.release ?? "" }),
  "notification.releasesPromoted": (args) => t("notification.releasesPromoted", { release: args.release ?? "" }),
  "notification.releasesRolledBack": (args) => t("notification.releasesRolledBack", { release: args.release ?? "" }),
  "notification.releasesPromotionFailed": (args) => t("notification.releasesPromotionFailed", { release: args.release ?? "" }),
  "notification.accessApproved": (args) => t("notification.accessApproved", { role: args.role ?? "" }),
  "notification.costsBudget": (args) => t("notification.costsBudget", { subject: args.subject ?? "" }),
  "notification.costsAnomaly": () => t("notification.costsAnomaly"),
  "notification.alarmsStateChanged": (args) => alarmText(args.alarm ?? "", args.state ?? ""),
  "notification.alarmsOther": (args) => t("notification.alarmsOther", { subject: args.subject ?? "" }),
};

/** Every message the panel can word, for the test that holds it to the router's topics. */
export const NOTIFICATION_MESSAGES: readonly string[] = Object.keys(MESSAGES);

/**
 * The entry's sentence. A world it does not name is called by its game; a
 * message from a newer version than this panel names its topic.
 */
export function notificationText(entry: InboxEntry, gameName: (gameId: string) => string | null): string {
  const say = MESSAGES[entry.message];
  if (say === undefined) return t("notification.unknown", { topic: entry.topic });
  const game = entry.args.game ?? entry.link?.gameId ?? "";
  const world = entry.args.world ?? gameName(game) ?? (game || t("notification.aServer"));
  return say(entry.args, world);
}

const SEVERITY: Readonly<Record<NotificationSeverity, StatusDescriptor>> = {
  info: { kind: "info", label: t("inbox.info") },
  success: { kind: "ok", label: t("inbox.success") },
  warning: { kind: "warning", label: t("inbox.warning") },
  critical: { kind: "error", label: t("inbox.critical") },
};

/** An entry's tone. The router sends every alarm change as a warning; a resolved one is good news. */
export function entrySeverity(entry: Pick<InboxEntry, "topic" | "severity" | "args">): NotificationSeverity {
  return entry.topic === "alarms.state_changed" && entry.args.state === "OK" ? "success" : entry.severity;
}

export function notificationStatus(severity: NotificationSeverity): StatusDescriptor {
  return SEVERITY[severity] ?? SEVERITY.info;
}
