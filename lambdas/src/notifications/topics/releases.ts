import { topic } from "../topic.ts";

// Releases: what members who follow releases see as one goes live.
const followed = { permission: "release.read" } as const;

export const releaseTopics = [
  topic({ id: "releases.promoting", audience: followed, severity: "info", args: ["release"] }),
  topic({ id: "releases.promoted", audience: followed, severity: "success", args: ["release"] }),
  topic({ id: "releases.rolled_back", audience: followed, severity: "warning", args: ["release"], optionalArgs: ["active"] }),
  topic({ id: "releases.promotion_failed", audience: { permission: "release.promote" }, severity: "critical", args: ["release", "execution"] }),
];
