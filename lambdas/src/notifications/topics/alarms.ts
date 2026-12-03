import { topic } from "../topic.ts";

// Any CloudWatch alarm of the deployment, and any other alert the alert
// topic carries: a new alarm in any root notifies with no change here.
const owner = { permission: "access.owner.grant" } as const;

export const alarmTopics = [
  topic({ id: "alarms.state_changed", audience: owner, severity: "warning", args: ["alarm", "state"] }),
  topic({ id: "alarms.other", audience: owner, severity: "warning", args: ["subject"] }),
];
