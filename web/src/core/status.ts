import type { AccessInvitation } from "../api/contract";
import type { Preset, ServerState, SessionStopFailure, StopFailureReason, World } from "../model";
import { onlyOlderRevisions } from "./presets";
import { t } from "../i18n";

/*
 * What a status mark says, in words every skin draws its own way: the kind
 * picks the tone and glyph, the label is the text.
 */

export type StatusKind = "ok" | "progress" | "off" | "unknown" | "ready" | "held" | "error" | "warning" | "info" | "archived" | "absent" | "pending";

/** `reason` says why, where the state alone does not (a host held by another world); a skin shows it once, as the state's tooltip. */
export type StatusDescriptor = { kind: StatusKind; label: string; reason?: string };

/** A session's state; a stop that failed and left it stopping is not progress (ADR-0111). */
export function sessionStatus(state: ServerState, stopFailure: SessionStopFailure | null = null): StatusDescriptor {
  if (state === "stopping" && stopFailure !== null) return { kind: "error", label: t("world.stopFailed") };
  switch (state) {
    case "running": return { kind: "ok", label: t("world.online") };
    case "starting": return { kind: "progress", label: t("world.starting") };
    case "stopping": return { kind: "progress", label: t("world.stopping") };
    case "moving": return { kind: "progress", label: t("world.moving") };
    case "stopped": return { kind: "off", label: t("world.statusStopped") };
    default: return { kind: "unknown", label: t("common.unknown") };
  }
}

/** Why a stop failed, in one sentence. */
export function stopFailureText(reason: StopFailureReason): string {
  switch (reason) {
    case "placement_unreadable": return t("world.stopFailurePlacementUnreadable");
    case "host_unreachable": return t("world.stopFailureHostUnreachable");
    case "save_failed": return t("world.stopFailureSaveFailed");
    case "save_timed_out": return t("world.stopFailureSaveTimedOut");
    case "world_not_on_host": return t("world.stopFailureWorldNotOnHost");
    case "host_activity_unknown": return t("world.stopFailureHostActivityUnknown");
    case "host_not_stoppable": return t("world.stopFailureHostNotStoppable");
    case "host_stop_timed_out": return t("world.stopFailureHostStopTimedOut");
    default: return t("world.stopFailureUnknown");
  }
}

// The unlit states are drawn on purpose: Archived and Not created carry their
// own glyphs instead of an empty cell.
export function worldStatus(world: World): StatusDescriptor {
  if (world.materialization === "archived") return { kind: "archived", label: t("world.archived") };
  if (world.materialization === "not_created") return { kind: "absent", label: t("world.notCreated") };
  if (!world.sessionControlAvailable) return { kind: "warning", label: t("world.noSessionWorkflow") };
  return { kind: "ready", label: t("common.ready") };
}

/** A world that could start but whose persistent host another world holds: not Ready, and the reason is said once. */
export function heldStatus(reason: string): StatusDescriptor {
  return { kind: "held", label: t("world.hostInUse"), reason };
}

export function buildStatus(status: Preset["buildStatus"]): StatusDescriptor {
  switch (status) {
    case "ready": return { kind: "ok", label: t("common.ready") };
    case "building": return { kind: "progress", label: t("world.building") };
    case "failed": return { kind: "error", label: t("world.buildFailed") };
    default: return { kind: "absent", label: t("world.notBuilt") };
  }
}

/**
 * What a preset's row says about builds. A preset whose published releases all
 * come from an older revision is ready; the build of the new revision is a
 * second, compact state beside it, never a replacement for it.
 */
export function presetBuildStates(preset: Preset): { status: StatusDescriptor; revision: StatusDescriptor | null } {
  const current = preset.build?.state === "starting" ? { kind: "pending" as const, label: t("world.awaitingDispatch") } : buildStatus(preset.buildStatus);
  if (!onlyOlderRevisions(preset)) return { status: current, revision: null };
  return { status: { kind: "ok", label: t("common.ready") }, revision: { kind: current.kind, label: t("world.newRevision", { status: current.label.charAt(0).toLowerCase() + current.label.slice(1) }) } };
}

export function hostStatus(state: "pending" | "running" | "stopping" | "stopped" | "unknown"): StatusDescriptor {
  switch (state) {
    case "running": return { kind: "ok", label: t("world.statusRunning") };
    case "pending": return { kind: "progress", label: t("common.pending") };
    case "stopping": return { kind: "progress", label: t("world.stopping") };
    case "stopped": return { kind: "off", label: t("world.statusStopped") };
    default: return { kind: "unknown", label: t("common.unknown") };
  }
}

/** An access invitation's state, the same words in every skin. */
export function invitationStatus(status: AccessInvitation["status"]): StatusDescriptor {
  switch (status) {
    case "PENDING": return { kind: "pending", label: t("common.pending") };
    case "USED": return { kind: "ok", label: t("access.used") };
    case "REVOKED": return { kind: "off", label: t("access.revoked") };
    default: return { kind: "off", label: t("access.expired") };
  }
}
