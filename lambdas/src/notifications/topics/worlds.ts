import { topic } from "../topic.ts";

// A world's sessions: what members see happen to the worlds they can see.
// Failures that need an operator go to those who may stop a session.
const seen = { permission: "status.read" } as const;
const operated = { permission: "session.stop" } as const;

export const worldTopics = [
  topic({ id: "worlds.starting", audience: seen, severity: "info", args: ["game"], optionalArgs: ["world", "requester"] }),
  topic({ id: "worlds.started", audience: seen, severity: "success", args: ["game"], optionalArgs: ["world", "address"] }),
  topic({ id: "worlds.start_failed", audience: seen, severity: "warning", args: ["game", "execution"], optionalArgs: ["world"] }),
  topic({ id: "worlds.moving", audience: seen, severity: "info", args: ["game"], optionalArgs: ["world"] }),
  topic({ id: "worlds.moved", audience: seen, severity: "success", args: ["game"], optionalArgs: ["world", "address"] }),
  topic({ id: "worlds.move_failed", audience: seen, severity: "warning", args: ["game", "execution"], optionalArgs: ["world"] }),
  topic({ id: "worlds.stopped_idle", audience: seen, severity: "info", args: ["game"], optionalArgs: ["world"] }),
  topic({ id: "worlds.stopped_session_cap", audience: seen, severity: "info", args: ["game"], optionalArgs: ["world"] }),
  topic({ id: "worlds.stop_cancelled", audience: seen, severity: "info", args: ["game"], optionalArgs: ["world"] }),
  topic({ id: "worlds.stop_failed", audience: operated, severity: "critical", args: ["game", "execution"], optionalArgs: ["world"] }),
  topic({ id: "worlds.host_activity_unknown", audience: operated, severity: "warning", args: ["game", "execution"], optionalArgs: ["world"] }),
  topic({ id: "worlds.watchdog_failed", audience: operated, severity: "critical", args: ["game", "execution"], optionalArgs: ["world"] }),
  topic({ id: "worlds.invited_you", audience: { self: true }, severity: "info", args: ["sender", "gameName", "world"] }),
  topic({ id: "worlds.invited_everyone", audience: seen, severity: "info", args: ["sender", "gameName", "world"] }),
];
