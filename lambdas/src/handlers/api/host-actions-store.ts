import { type DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

import type { ConsoleStatus } from "../../../../contract/console.ts";
import type { HostActionEntry } from "../../../../contract/hosts.ts";
import { hostActionPartition, hostActionSortKey } from "../../access/keys.ts";
import { HOST_ACTION_RECORD_DAYS, isHostAction, type HostActionRecords } from "../../control-plane/host-control.ts";
import { document, tableName } from "./access-store.ts";
import { isConditionFailure } from "./conditions.ts";

function entryFromItem(item: Readonly<Record<string, unknown>>): HostActionEntry | null {
  const text = (key: string) => (typeof item[key] === "string" ? item[key] as string : "");
  if (!isHostAction(item.action)) return null;
  return {
    id: text("action_id"),
    at: text("created_at"),
    identityId: text("identity_id"),
    // A deleted person's records keep their id and lose their name (ADR-0071).
    displayName: typeof item.display_name === "string" ? item.display_name : null,
    agent: typeof item.agent_name === "string" ? item.agent_name : null,
    action: item.action,
    worldId: typeof item.world_id === "string" ? item.world_id : null,
    status: (text("status") || "pending") as ConsoleStatus,
    result: typeof item.result === "object" && item.result !== null ? item.result as Record<string, string> : null,
    error: item.status !== "succeeded" && typeof item.output === "string" ? item.output : null,
  };
}

/** A host's actions in the access table, one partition per host (ADR-0126). */
export function dynamoHostActionRecords(client: DynamoDBDocumentClient, table: string): HostActionRecords {
  return {
    append: async (entry, hostId, { agentClientId, diagnosticsKey }) => {
      await client.send(new PutCommand({ TableName: table, Item: {
        pk: hostActionPartition(hostId), sk: hostActionSortKey(entry.at, entry.id), action_id: entry.id, created_at: entry.at,
        identity_id: entry.identityId, display_name: entry.displayName, host_id: hostId, action: entry.action, status: entry.status,
        ...(entry.worldId === null ? {} : { world_id: entry.worldId }),
        ...(diagnosticsKey === null ? {} : { diagnostics_key: diagnosticsKey }),
        ...(agentClientId === null || entry.agent === null ? {} : { agent_client_id: agentClientId, agent_name: entry.agent }),
        ttl: Math.floor(Date.parse(entry.at) / 1000) + HOST_ACTION_RECORD_DAYS * 24 * 3600,
      } }));
    },
    recent: async (hostId, limit) => {
      const page = await client.send(new QueryCommand({
        TableName: table, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": hostActionPartition(hostId) },
        ScanIndexForward: false, Limit: limit,
      }));
      return (page.Items ?? []).map(entryFromItem).filter((entry): entry is HostActionEntry => entry !== null);
    },
    settle: async (hostId, entry, settled) => {
      try {
        await client.send(new UpdateCommand({
          TableName: table, Key: { pk: hostActionPartition(hostId), sk: hostActionSortKey(entry.at, entry.id) },
          UpdateExpression: "SET #status = :status, #result = :result, #output = :output, completed_at = :now",
          ConditionExpression: "#status = :pending",
          ExpressionAttributeNames: { "#status": "status", "#result": "result", "#output": "output" },
          ExpressionAttributeValues: {
            ":status": settled.status, ":result": settled.result, ":output": settled.output,
            ":now": new Date().toISOString(), ":pending": "pending",
          },
        }));
      } catch (error) {
        // Another reader settled it first; its answer is the same.
        if (!isConditionFailure(error)) throw error;
      }
    },
  };
}

export const awsHostActionRecords: HostActionRecords = dynamoHostActionRecords(document, tableName);
