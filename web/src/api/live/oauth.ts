import { ApiError } from "../contract";
import { request } from "./request";
import { t } from "../../i18n";

const INVALID = t("connect.connectionRequestNoLonger");

export type OAuthAuthorizationSummary = Readonly<{
  client: { name: string; redirectOrigin: string };
  scopes: readonly string[];
}>;

export async function inspectOAuthAuthorization(authorizationRequest: string): Promise<OAuthAuthorizationSummary> {
  return request<OAuthAuthorizationSummary>("/oauth/authorize/inspect", { method: "POST", body: { request: authorizationRequest }, failure: INVALID });
}

export async function decideOAuthAuthorization(authorizationRequest: string, approved: boolean): Promise<string> {
  const body = await request<{ redirect_to?: unknown }>("/oauth/authorize", { method: "POST", body: { request: authorizationRequest, approved }, failure: INVALID });
  if (typeof body.redirect_to !== "string") throw new ApiError("failed", t("connect.spawnpointDidNotReturn"));
  return body.redirect_to;
}
