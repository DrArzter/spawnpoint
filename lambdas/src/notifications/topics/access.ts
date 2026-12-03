import { topic } from "../topic.ts";

// Access to the panel: what a person hears about their own access.
export const accessTopics = [
  topic({ id: "access.approved", audience: { self: true }, severity: "success", args: ["role"] }),
];
