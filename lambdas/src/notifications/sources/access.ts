import { parseInvitationEvent } from "../../domain/invitations.ts";
import type { NotifyEvent } from "../topic.ts";

// Access events as notifications (ADR-0113): an approval tells its person, a
// game invitation tells whom it invites, never its sender.

const text = (value: unknown): string | null => typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 200) : null;

export function accessNotification(detailType: string, detail: unknown, eventId: string, at: string): NotifyEvent | null {
  if (detailType === "Access Approved") {
    const record = typeof detail === "object" && detail !== null ? detail as Record<string, unknown> : {};
    const identityId = text(record.identityId);
    const role = text(record.roleName);
    if (identityId === null || role === null) return null;
    return { eventId, at, topic: "access.approved", args: { role }, link: null, identityIds: [identityId] };
  }
  if (detailType === "Game Invitation") {
    const invitation = parseInvitationEvent(detail);
    if (invitation === null) return null;
    const args = { sender: invitation.senderDisplayName, gameName: invitation.gameName, world: invitation.worldName };
    const link = { gameId: invitation.gameId, worldId: invitation.worldId };
    return invitation.audience === "direct"
      ? { eventId, at, topic: "worlds.invited_you", args, link, identityIds: invitation.recipientIdentityIds, exclude: [invitation.senderIdentityId] }
      : { eventId, at, topic: "worlds.invited_everyone", args, link, exclude: [invitation.senderIdentityId] };
  }
  return null;
}
