import { awsSpend } from "../../control-plane/aws-cost-explorer-spend.ts";
import { dynamoSpendStore } from "../../control-plane/spend-store.ts";
import { accessTable, tableName } from "./access-store.ts";
import { spendFeature } from "./spend.ts";

// The spend as deployed: its port bound to Cost Explorer and Budgets, its figures kept in the access table.
export const deployedSpend = spendFeature({ source: awsSpend, store: dynamoSpendStore(accessTable, tableName), now: () => new Date() });
