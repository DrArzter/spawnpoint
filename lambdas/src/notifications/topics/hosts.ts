import { topic } from "../topic.ts";

// The hosts behind the worlds: what costs money when it goes wrong.
export const hostTopics = [
  topic({ id: "hosts.drain_failed", audience: { permission: "host.manage" }, severity: "critical", args: ["host", "execution"] }),
];
