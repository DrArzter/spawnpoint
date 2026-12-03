import type { AccessTable } from "../access/table.ts";
import type { NotificationStore } from "./router.ts";

const conditionFailed = (error: unknown): boolean => error instanceof Error && error.name === "ConditionalCheckFailedException";

/** The router's writes to the notifications table, through the table port. */
export function notificationStore(table: AccessTable, tableName: string): NotificationStore {
  return {
    async putEntry(item) {
      try {
        await table.put({ TableName: tableName, Item: item, ConditionExpression: "attribute_not_exists(pk)" });
      } catch (error) {
        if (!conditionFailed(error)) throw error;
      }
    },
    async putEvent(item) {
      await table.put({ TableName: tableName, Item: item });
    },
  };
}
