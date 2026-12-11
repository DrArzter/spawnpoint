import { spendCacheKey } from "../access/keys.ts";
import type { AccessTable } from "../access/table.ts";
import type { Spend } from "../../../contract/spend.ts";

// The last good spend read, kept in the access table (ADR-0124) so that every
// container of the API shares one read of Cost Explorer.

/** Where the feature keeps its last good figures. */
export type SpendStore = Readonly<{
  load: () => Promise<Spend | null>;
  save: (spend: Spend) => Promise<void>;
}>;

/** The store over the access table port. Attributes are `fetched_at` and `figures` (the figures as JSON). */
export function dynamoSpendStore(table: AccessTable, tableName: string): SpendStore {
  return {
    async load() {
      const { Item: item } = await table.get({ TableName: tableName, Key: spendCacheKey, ConsistentRead: true });
      if (typeof item?.figures !== "string") return null;
      try {
        const figures = JSON.parse(item.figures) as Spend;
        // The stored time is the one that counts; the figures' own copy follows it.
        return typeof item.fetched_at === "string" ? { ...figures, fetchedAt: item.fetched_at } : null;
      } catch {
        return null;
      }
    },
    async save(spend) {
      await table.put({ TableName: tableName, Item: { ...spendCacheKey, fetched_at: spend.fetchedAt, figures: JSON.stringify(spend) } });
    },
  };
}
