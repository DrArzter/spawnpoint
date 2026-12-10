import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export const accessTokenLifetimeSeconds = 15 * 60;
export const refreshSessionLifetimeSeconds = 30 * 24 * 60 * 60;
export const refreshCookieName = "spawnpoint.refresh";
export const browserSessionCookieName = "__Host-spawnpoint.session";

// What a provider vouches for. `username` is the handle on that provider and
// `email` the address it verified or was given; either may be absent, and
// neither is the subject, which is the provider's own stable id.
export type LoginPrincipal = Readonly<{
  provider: string;
  subject: string;
  displayName: string;
  username: string | null;
  photoUrl: string | null;
  email: string | null;
}>;

export type AccessSubject = Readonly<{
  loginSessionId: string;
  principal: LoginPrincipal;
}>;

export type RefreshCredential = Readonly<{
  loginSessionId: string;
  token: string;
  tokenHash: string;
}>;

function encodedJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function issueRefreshCredential(loginSessionId: string = randomUUID()): RefreshCredential {
  const secret = randomBytes(32).toString("base64url");
  return {
    loginSessionId,
    token: `${loginSessionId}.${secret}`,
    tokenHash: createHmac("sha256", "spawnpoint-refresh-credential-v1").update(secret).digest("base64url"), // NOSONAR domain-separation label, not a secret; changing it ends every login session
  };
}

export function parseRefreshCredential(token: string): Omit<RefreshCredential, "token"> | null {
  const [loginSessionId, secret, extra] = token.split(".");
  if (!loginSessionId || !secret || extra !== undefined || !/^[0-9a-f-]{36}$/.test(loginSessionId) || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  return {
    loginSessionId,
    tokenHash: createHmac("sha256", "spawnpoint-refresh-credential-v1").update(secret).digest("base64url"), // NOSONAR domain-separation label, not a secret; changing it ends every login session
  };
}

export function equalRefreshHashes(expected: string, actual: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function refreshCookie(token: string, sameSite: "Strict" | "None"): string {
  return `${refreshCookieName}=${token}; Path=/auth; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${refreshSessionLifetimeSeconds}`;
}

export function expiredRefreshCookie(sameSite: "Strict" | "None"): string {
  return `${refreshCookieName}=; Path=/auth; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=0`;
}

export function browserSessionCookie(token: string, sameSite: "Strict" | "None"): string {
  return `${browserSessionCookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${refreshSessionLifetimeSeconds}`;
}

export function expiredBrowserSessionCookie(sameSite: "Strict" | "None"): string {
  return `${browserSessionCookieName}=; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=0`;
}

export function trustedCookieRequest(method: string, hasCookie: boolean, origin: string | undefined, allowedOrigins: readonly string[]): boolean {
  if (method === "GET" || method === "HEAD" || !hasCookie) return true;
  return origin !== undefined && allowedOrigins.includes(origin);
}
