import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { verifyIdToken, type JwksFetcher, type OidcClaims, type OidcIssuer } from "./oidc.ts";

export type TelegramProfile = Readonly<{
  telegramId: string;
  displayName: string;
  username: string | null;
  photoUrl: string | null;
}>;

type TelegramLoginPayload = Readonly<Record<string, unknown>>;

const loginKeys = ["id", "first_name", "last_name", "username", "photo_url", "auth_date"] as const;
export const legacySessionLifetimeSeconds = 12 * 60 * 60;
const loginFreshnessSeconds = 10 * 60;
const telegramIssuer: OidcIssuer = {
  name: "Telegram",
  issuers: ["https://oauth.telegram.org"],
  jwksUrl: "https://oauth.telegram.org/.well-known/jwks.json",
};

function equalHex(expected: string, actual: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(actual)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}

// Telegram user ids fit in 52 bits, so a JSON number holds one exactly.
function telegramId(value: unknown): string {
  if (typeof value === "number") return Number.isSafeInteger(value) ? String(value) : "";
  return typeof value === "string" ? value : "";
}

function profileFromValues(values: Readonly<Record<string, string>>): TelegramProfile | null {
  if (!/^[1-9]\d{4,19}$/.test(values.id ?? "")) return null;
  const firstName = (values.first_name ?? "").trim();
  const lastName = (values.last_name ?? "").trim();
  const displayName = [firstName, lastName].filter(Boolean).join(" ") || `Telegram ${values.id}`;
  return {
    telegramId: values.id!,
    displayName,
    username: values.username?.trim() || null,
    photoUrl: values.photo_url?.trim() || null,
  };
}

function freshAuthDate(value: string | undefined, nowSeconds: number): boolean {
  const authDate = Number(value);
  return Number.isInteger(authDate) && authDate <= nowSeconds + 30 && nowSeconds - authDate <= loginFreshnessSeconds;
}

export function verifyLoginWidget(payload: TelegramLoginPayload, botToken: string, nowSeconds = Math.floor(Date.now() / 1000)): TelegramProfile | null {
  const hash = typeof payload.hash === "string" ? payload.hash : "";
  const values: Record<string, string> = {};
  for (const key of loginKeys) {
    const value = payload[key];
    if (typeof value === "string" && value !== "") values[key] = value;
  }
  if (!freshAuthDate(values.auth_date, nowSeconds)) return null;
  const dataCheckString = Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHash("sha256").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString).digest("hex");
  return equalHex(expected, hash) ? profileFromValues(values) : null;
}

export function verifyMiniAppInitData(initData: string, botToken: string, nowSeconds = Math.floor(Date.now() / 1000)): TelegramProfile | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  params.delete("hash");
  const values = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (!freshAuthDate(params.get("auth_date") ?? undefined, nowSeconds)) return null;
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest(); // NOSONAR fixed key set by the Telegram Mini App specification
  const expected = createHmac("sha256", secret).update(values.map(([key, value]) => `${key}=${value}`).join("\n")).digest("hex");
  if (!equalHex(expected, hash)) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null") as Record<string, unknown> | null;
    if (user === null) return null;
    const profileValues: Record<string, string> = {
      id: telegramId(user.id),
      first_name: typeof user.first_name === "string" ? user.first_name : "",
      last_name: typeof user.last_name === "string" ? user.last_name : "",
      username: typeof user.username === "string" ? user.username : "",
      photo_url: typeof user.photo_url === "string" ? user.photo_url : "",
    };
    return profileFromValues(profileValues);
  } catch {
    return null;
  }
}

function oidcProfile(claims: OidcClaims): TelegramProfile | null {
  const id = telegramId(claims.id);
  if (!/^[1-9]\d{4,19}$/.test(id)) return null;
  return profileFromValues({
    id,
    first_name: typeof claims.name === "string" ? claims.name : "",
    username: typeof claims.preferred_username === "string" ? claims.preferred_username : "",
    photo_url: typeof claims.picture === "string" ? claims.picture : "",
  });
}

export async function verifyOidcIdToken(
  idToken: string,
  clientId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  fetcher: JwksFetcher = fetch,
): Promise<TelegramProfile | null> {
  // BotFather hands out numeric client ids; anything else was never Telegram's.
  if (!/^\d+$/.test(clientId)) return null;
  const claims = await verifyIdToken(telegramIssuer, idToken, clientId, nowSeconds, fetcher);
  return claims === null ? null : oidcProfile(claims);
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}
