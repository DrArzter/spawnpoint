import { type DynamoDBDocumentClient, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";

import type { FlagChange } from "../../../../contract/flags.ts";
import { flagChangePartition, flagChangeSortKey } from "../../access/keys.ts";
import { document, tableName } from "./access-store.ts";
import { FLAG_CHANGE_RECORD_DAYS, type FlagChangeRecords } from "./flags.ts";

const names = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** The feature flag changes in the access table (ADR-0127). */
export function dynamoFlagChangeRecords(client: DynamoDBDocumentClient, table: string): FlagChangeRecords {
  return {
    append: async (change) => {
      await client.send(new PutCommand({ TableName: table, Item: {
        pk: flagChangePartition, sk: flagChangeSortKey(change.at, change.id), change_id: change.id, created_at: change.at,
        identity_id: change.identityId, display_name: change.displayName, turned_off: change.turnedOff, turned_on: change.turnedOn,
        ttl: Math.floor(Date.parse(change.at) / 1000) + FLAG_CHANGE_RECORD_DAYS * 24 * 3600,
      } }));
    },
    recent: async (limit) => {
      const page = await client.send(new QueryCommand({
        TableName: table, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": flagChangePartition },
        ScanIndexForward: false, Limit: limit,
      }));
      // A deleted person's changes keep their id and lose their name (ADR-0071).
      return (page.Items ?? []).map((item) => ({
        id: String(item.change_id ?? ""), at: String(item.created_at ?? ""), identityId: String(item.identity_id ?? ""),
        displayName: typeof item.display_name === "string" ? item.display_name : null,
        turnedOff: names(item.turned_off), turnedOn: names(item.turned_on),
      }));
    },
  };
}

export const awsFlagChangeRecords: FlagChangeRecords = dynamoFlagChangeRecords(document, tableName);
