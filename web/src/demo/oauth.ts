import type { OAuthAuthorizationSummary } from "../api/live/oauth";
import { demoLatency } from "./flag";

/** The demo's answers to a connection request, so the live client never imports the demo. */
export async function inspectDemoOAuthAuthorization(): Promise<OAuthAuthorizationSummary> {
  await demoLatency();
  return { client: { name: "Codex", redirectOrigin: "http://127.0.0.1" }, scopes: ["spawnpoint.read", "spawnpoint.operate"] };
}

export async function decideDemoOAuthAuthorization(): Promise<string> {
  await demoLatency();
  return `${window.location.origin}${window.location.pathname}?demo#/profile`;
}
