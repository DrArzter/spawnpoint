import { topic } from "../topic.ts";

// The account's money: only the Owner holds the reserved permission.
const owner = { permission: "access.owner.grant" } as const;

export const costTopics = [
  topic({ id: "costs.budget", audience: owner, severity: "critical", args: ["subject"] }),
  topic({ id: "costs.anomaly", audience: owner, severity: "critical", args: [], optionalArgs: ["impact"] }),
];
