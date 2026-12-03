import type { Inbox, InboxEntry, MarkRead, NotificationLink, NotificationSeverity } from "../../../contract/notifications.ts";
import type { AccessTable, StoredItem } from "../access/table.ts";
import { ENTRY_ID, inboxEntryKey, inboxPartition } from "./keys.ts";

// A person's inbox (ADR-0113): read newest first, marked read by its owner,
// erased with its identity.

const PAGE = 50;
const SEVERITIES: ReadonlySet<string> = new Set(["info", "success", "warning", "critical"]);

function entry(item: StoredItem): InboxEntry {
  const link = item.link as NotificationLink | null | undefined;
  return {
    id: String(item.sk),
    topic: String(item.topic),
    severity: (SEVERITIES.has(String(item.severity)) ? item.severity : "info") as NotificationSeverity,
    message: String(item.message),
    args: typeof item.args === "object" && item.args !== null ? item.args as Record<string, string> : {},
    link: link && typeof link.gameId === "string" ? { gameId: link.gameId, worldId: link.worldId ?? null } : null,
    at: String(item.at),
    read: typeof item.read_at === "string",
  };
}

export async function readInbox(table: AccessTable, tableName: string, identityId: string): Promise<Inbox> {
  const [page, unread] = await Promise.all([
    table.query({
      TableName: tableName, KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": inboxPartition(identityId) }, ScanIndexForward: false, Limit: PAGE,
    }),
    table.query({
      TableName: tableName, KeyConditionExpression: "pk = :pk", FilterExpression: "attribute_not_exists(read_at)",
      ExpressionAttributeValues: { ":pk": inboxPartition(identityId) }, Select: "COUNT",
    }),
  ]);
  return { entries: (page.Items ?? []).map(entry), unread: unread.Count ?? 0 };
}

/** The ids to mark, or null when the request names none correctly. */
export function parseMarkRead(body: unknown): MarkRead | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  if (record.all === true) return { all: true };
  const ids = record.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > PAGE) return null;
  return ids.every((id) => typeof id === "string" && ENTRY_ID.test(id)) ? { ids: ids as string[] } : null;
}

async function unreadIds(table: AccessTable, tableName: string, identityId: string): Promise<string[]> {
  const page = await table.query({
    TableName: tableName, KeyConditionExpression: "pk = :pk", FilterExpression: "attribute_not_exists(read_at)",
    ExpressionAttributeValues: { ":pk": inboxPartition(identityId) }, ProjectionExpression: "sk",
  });
  return (page.Items ?? []).map((item) => String(item.sk));
}

export async function markRead(table: AccessTable, tableName: string, identityId: string, request: MarkRead, now: string): Promise<number> {
  const ids = "all" in request ? await unreadIds(table, tableName, identityId) : request.ids;
  let marked = 0;
  for (const id of ids) {
    try {
      await table.update({ // NOSONAR sequential: a bounded page of one person's entries
        TableName: tableName, Key: inboxEntryKey(identityId, id),
        UpdateExpression: "SET read_at = :now", ConditionExpression: "attribute_exists(pk) AND attribute_not_exists(read_at)",
        ExpressionAttributeValues: { ":now": now },
      });
      marked += 1;
    } catch (error) {
      if (!(error instanceof Error && error.name === "ConditionalCheckFailedException")) throw error;
    }
  }
  return marked;
}

/** Deletes every entry of an identity's inbox, when the identity is deleted. */
export async function eraseInbox(table: AccessTable, tableName: string, identityId: string): Promise<number> {
  let erased = 0;
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await table.query({ // NOSONAR paginated: the next token comes from the previous page
      TableName: tableName, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": inboxPartition(identityId) },
      ProjectionExpression: "pk, sk", ExclusiveStartKey: cursor,
    });
    for (const item of page.Items ?? []) {
      await table.delete({ TableName: tableName, Key: { pk: item.pk, sk: item.sk } }); // NOSONAR sequential: at most 30 days of one person's entries
      erased += 1;
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor !== undefined);
  return erased;
}
