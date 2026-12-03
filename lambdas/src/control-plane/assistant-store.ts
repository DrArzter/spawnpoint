import { assistantDailyUseKey, assistantMonthlySpendKey } from "../access/keys.ts";
import type { AccessTable } from "../access/table.ts";
import { type AssistantBudget } from "./assistant.ts";

const DAY_SECONDS = 24 * 3600;
function isConditionFailure(error: unknown): boolean {
  return error instanceof Error && error.name === "ConditionalCheckFailedException";
}

/** The assistant's daily counts and monthly spend in the access table. */
export function tableAssistantBudget(table: AccessTable, name: string, now: () => Date = () => new Date()): AssistantBudget {
  const expires = (days: number) => Math.floor(now().getTime() / 1000) + days * DAY_SECONDS;
  return {
    claimDailyUse: async (identityId, day, limit) => {
      try {
        await table.update({
          TableName: name, Key: assistantDailyUseKey(identityId, day),
          UpdateExpression: "SET #ttl = if_not_exists(#ttl, :ttl) ADD #count :one",
          ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
          ExpressionAttributeNames: { "#count": "count", "#ttl": "ttl" },
          ExpressionAttributeValues: { ":one": 1, ":limit": limit, ":ttl": expires(2) },
        });
        return true;
      } catch (error) {
        if (isConditionFailure(error)) return false;
        throw error;
      }
    },
    monthlySpend: async (month) => {
      const { Item: item } = await table.get({ TableName: name, Key: assistantMonthlySpendKey(month), ConsistentRead: true });
      return typeof item?.micro_usd === "number" ? item.micro_usd : 0;
    },
    addSpend: async (month, microUsd) => {
      await table.update({
        TableName: name, Key: assistantMonthlySpendKey(month),
        UpdateExpression: "SET #ttl = if_not_exists(#ttl, :ttl) ADD micro_usd :cost",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: { ":cost": microUsd, ":ttl": expires(400) },
      });
    },
  };
}
