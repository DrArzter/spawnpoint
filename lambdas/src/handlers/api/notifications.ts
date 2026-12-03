import type { Identity } from "../../access/domain.ts";
import { eraseInbox, markRead, parseMarkRead, readInbox } from "../../notifications/inbox.ts";
import { errorResponse, parseJsonObject, response, type Event, type Response } from "./http.ts";
import { accessTable } from "./access-store.ts";

// A person's own notification inbox (ADR-0113).

const notificationsTable = (process.env.NOTIFICATIONS_TABLE ?? "").trim();

export async function inbox(identity: Identity): Promise<Response> {
  if (notificationsTable === "") return errorResponse(503, "notifications_unavailable");
  return response(200, await readInbox(accessTable, notificationsTable, identity.id));
}

export async function markInboxRead(identity: Identity, event: Event): Promise<Response> {
  const request = parseMarkRead(parseJsonObject(event));
  if (request === null) return errorResponse(400, "invalid_notification_read");
  if (notificationsTable === "") return errorResponse(503, "notifications_unavailable");
  const marked = await markRead(accessTable, notificationsTable, identity.id, request, new Date().toISOString());
  return response(200, { marked });
}

/** Deletes a deleted identity's inbox; nothing to do where the table is not configured. */
export async function eraseNotifications(identityId: string): Promise<number> {
  return notificationsTable === "" ? 0 : eraseInbox(accessTable, notificationsTable, identityId);
}
