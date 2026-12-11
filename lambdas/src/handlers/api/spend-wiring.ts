import { awsSpend } from "../../control-plane/aws-cost-explorer-spend.ts";
import { spendFeature } from "./spend.ts";

// The spend as deployed: its port bound to Cost Explorer and Budgets.
export const deployedSpend = spendFeature({ source: awsSpend, now: () => new Date() });
