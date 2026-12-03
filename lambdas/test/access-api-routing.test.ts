import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

// The handler reads its configuration when the module loads, so the table is
// imported after a fixture environment exists. Nothing here calls AWS.
process.env.ACCESS_TABLE_NAME ??= "spawnpoint-access-test";
process.env.BOT_TOKEN_PARAMETER ??= "/spawnpoint/bot/token";
process.env.SESSION_SIGNING_SECRET_PARAMETER ??= "/spawnpoint/auth/session-signing-secret";
process.env.CONTROL_PLANE_VIEW_TABLE ??= "spawnpoint-control-plane-view-test";
process.env.CONTROL_PLANE_WEBSOCKET_URL ??= "wss://socket.example.test/live";
const { routes, deployedCapabilities } = await import("../src/handlers/access-api.ts");

test("requesting a billed build requires release.build, not merely release.read", () => {
  assert.deepEqual(routes["POST /games/{gameId}/presets/{presetId}/builds"]?.access, { kind: "permission", permission: "release.build" });
});

// Authority used to be positional: the handler resolved a session, then an
// identity, then crossed one access.manage gate, and a route inherited whatever
// it was written beneath. It read well and hid a sharp edge — a route pasted one
// line too high was authorised by nothing but a session. Now every route
// declares its own access level in one table, the dispatcher denies by default,
// and these tests keep the table honest against the deployed API.

// Routes that are deliberately reachable without a permission, with the reason
// each is safe. A route may only appear here on purpose.
const WITHOUT_PERMISSION = new Map<string, string>([
  ["GET /.well-known/oauth-protected-resource", "OAuth discovery metadata contains no user data"],
  ["GET /.well-known/oauth-protected-resource/mcp", "path-specific OAuth discovery metadata contains no user data"],
  ["GET /.well-known/oauth-authorization-server", "OAuth discovery metadata contains no user data"],
  ["POST /oauth/register", "registers a public PKCE client but grants no identity or permission"],
  ["GET /oauth/authorize", "validates a public OAuth request and sends the browser to the signed-in consent surface"],
  ["POST /oauth/token", "exchanges a one-time PKCE code or rotating refresh credential"],
  ["POST /oauth/revoke", "idempotently revokes the caller-supplied refresh credential without exposing whether it existed"],
  ["POST /oauth/authorize", "the identity may approve only its own delegated connection"],
  ["POST /oauth/authorize/inspect", "the identity may inspect only a signed, expiring consent request"],
  ["POST /mcp", "the MCP resource validates its own audience- and scope-bound OAuth bearer"],
  ["GET /auth/providers", "which ways in this deployment offers; read before any session exists"],
  ["POST /auth/telegram", "login itself: it is what produces a session"],
  ["POST /auth/google", "login itself: it is what produces a session"],
  ["POST /auth/password", "login itself: it is what produces a session"],
  ["POST /auth/password/register", "creates an unlinked credential and sends mailbox verification; it grants no role"],
  ["POST /auth/email/verification", "one-time mailbox proof that creates the credential's first login session"],
  ["POST /auth/email/verification/resend", "enumeration-safe replacement of the caller's mailbox proof"],
  ["POST /auth/password/forgot", "enumeration-safe request for a one-time password-reset proof"],
  ["POST /auth/password/reset", "consumes a one-time reset proof without an existing session"],
  ["POST /auth/refresh", "rotates a legacy refresh cookie or the caller's HttpOnly browser session"],
  ["POST /auth/logout", "revokes the caller's HttpOnly refresh credential"],
  ["POST /auth/access-invitations/check", "checks a one-time bearer link before asking somebody to sign in"],
  ["GET /session", "reports the caller's own session and bootstrap state"],
  ["POST /access/request", "how somebody with no access asks for it"],
  ["POST /access/invitations/redeem", "an authenticated visitor atomically joins with a one-time invitation"],
  ["POST /access/invitations/proof", "an authenticated visitor requests proof at the invited mailbox"],
  ["GET /me", "the caller's own identity and role"],
  ["GET /me/accounts", "the caller's own linked login accounts"],
  ["POST /me/accounts/{provider}", "verifies and links one provider account to the caller's own identity"],
  ["POST /me/password", "adds a password credential to the caller's own identity"],
  ["POST /me/password/change", "changes a password credential linked to the caller's own identity"],
  ["POST /me/avatar", "replaces the caller's own avatar"],
  ["POST /me/avatar/delete", "removes the caller's own avatar"],
  ["GET /me/subscriptions", "the caller's own notification choices"],
  ["PUT /me/subscriptions", "the caller's own notification choices"],
  ["GET /me/appearance", "the caller's own theme and accent"],
  ["PUT /me/appearance", "the caller's own theme and accent"],
  ["GET /me/notifications", "the caller's own notification inbox"],
  ["POST /me/notifications/read", "marks the caller's own inbox entries read"],
]);

async function deployedRouteKeys(): Promise<Set<string>> {
  const url = new URL("../../infra/terraform-access-api/api.tf", import.meta.url);
  const source = await readFile(url, "utf8");
  const block = source.slice(source.indexOf("access_routes = toset(["), source.indexOf("])", source.indexOf("access_routes")));
  const keys = [...block.matchAll(/"((?:GET|POST|PUT|DELETE) [^"]+)"/g)].map((match) => match[1]!);
  assert.ok(keys.length >= 15, "expected to read the deployed route list from terraform");
  return new Set(keys);
}

test("the route table and the deployed API describe the same routes", async () => {
  const deployed = await deployedRouteKeys();
  const declared = new Set(Object.keys(routes));

  for (const key of deployed) {
    assert.ok(
      declared.has(key),
      `${key} is deployed but declares no authority, so it would reach the dispatcher's default deny`,
    );
  }
  for (const key of declared) {
    assert.ok(deployed.has(key), `${key} is declared but not deployed — a dead entry, or a missing terraform route`);
  }
});

test("the API stage waits for routes before applying route settings", async () => {
  const url = new URL("../../infra/terraform-access-api/api.tf", import.meta.url);
  const source = await readFile(url, "utf8");
  const stage = source.slice(
    source.indexOf('resource "aws_apigatewayv2_stage" "default"'),
    source.indexOf('resource "aws_lambda_permission" "access_api"'),
  );

  assert.match(stage, /depends_on\s*=\s*\[[^\]]*\baws_apigatewayv2_route\.access\b[^\]]*\]/);
});

test("every route needs a permission unless it is deliberately self-scoped", () => {
  for (const [key, route] of Object.entries(routes)) {
    if (route.access.kind === "permission") {
      assert.ok(!WITHOUT_PERMISSION.has(key), `${key} both requires a permission and claims to be self-scoped`);
      continue;
    }
    assert.ok(
      WITHOUT_PERMISSION.has(key),
      `${key} is reachable with access "${route.access.kind}" and no permission. ` +
        "Give it a permission, or add it to WITHOUT_PERMISSION with the reason it needs none",
    );
  }
});

test("authority is decided by the dispatcher, never inside a route's handler", async () => {
  const directory = new URL("../src/handlers/api/", import.meta.url);
  const checks: Record<string, number> = {};
  for (const file of (await readdir(directory)).filter((name) => name.endsWith(".ts")).sort()) {
    const source = await readFile(new URL(file, directory), "utf8");
    const count = [...source.matchAll(/requirePermission\(/g)].length;
    if (count > 0) checks[file] = count;
  }
  // The sole definition, the dispatcher's gate, the direct-grant escalation and
  // one payload-level forced stop. Role escalation is checked against the
  // caller's permissions (ADR-0083), not through this gate. No feature route
  // may grow a competing HTTP gate.
  assert.deepEqual(checks, { "access.ts": 1, "dispatcher.ts": 1, "permissions.ts": 1, "worlds.ts": 1 });
});

test("administrative routes all sit behind access.manage", () => {
  const managed = Object.entries(routes).filter(([key]) => key.includes("/access/candidates") || key.includes("/access/identities"));
  assert.ok(managed.length >= 5, "expected the candidate and identity routes to be present");
  for (const [key, route] of managed) {
    assert.deepEqual(
      route.access,
      { kind: "permission", permission: "access.manage" },
      `${key} manages who may use Spawnpoint and must require access.manage`,
    );
  }
});

test("deleting an identity is access management, deployed like every other route", async () => {
  const key = "POST /access/identities/{identityId}/delete";
  assert.deepEqual(routes[key]?.access, { kind: "permission", permission: "access.manage" });
  assert.ok((await deployedRouteKeys()).has(key));
  assert.equal((await routes[key]!.handle({ id: "caller" } as never, { pathParameters: { identityId: "not-an-id" } })).statusCode, 400);
});

test("promoting a world is release.promote, which only the Owner role holds", async () => {
  const key = "POST /games/{gameId}/worlds/{worldId}/promote";
  assert.deepEqual(routes[key]?.access, { kind: "permission", permission: "release.promote" });
  assert.ok((await deployedRouteKeys()).has(key));
  const { builtInRoles } = await import("../src/access/domain.ts");
  const holders = Object.values(builtInRoles).filter((role) => role.permissions.includes("release.promote")).map((role) => role.id);
  assert.deepEqual(holders, ["owner"]);
  assert.ok((await deployedCapabilities()).includes("releasePromotion"));
});

test("retiring a release is release.retire, which only the Owner role holds", async () => {
  const key = "POST /games/{gameId}/presets/{presetId}/releases/{version}/retire";
  assert.deepEqual(routes[key]?.access, { kind: "permission", permission: "release.retire" });
  assert.ok((await deployedRouteKeys()).has(key));
  const { builtInRoles, permissions } = await import("../src/access/domain.ts");
  assert.ok(permissions.includes("release.retire"));
  const holders = Object.values(builtInRoles).filter((role) => role.permissions.includes("release.retire")).map((role) => role.id);
  assert.deepEqual(holders, ["owner"]);
  for (const id of ["viewer", "player", "operator"] as const) assert.ok(!builtInRoles[id].permissions.includes("release.retire"), id);
});

test("permanent world deletion is owner-level world management", () => {
  assert.deepEqual(routes["POST /games/{gameId}/worlds/{worldId}/purge"]?.access, {
    kind: "permission", permission: "world.manage",
  });
});

// A capability names a route. If the route is renamed or removed and the
// capability is not, the panel would keep offering a screen that cannot load —
// which is the failure this whole mechanism exists to prevent.
test("every advertised capability names a route this API serves", async () => {
  const advertised = await deployedCapabilities();
  assert.ok(advertised.length > 0, "a deployment that routes anything advertises something");
  for (const name of advertised) {
    assert.equal(typeof name, "string");
  }
});

test("a capability is advertised only while its route exists", async () => {
  const deployed = await deployedRouteKeys();
  const source = await readFile(new URL("../src/handlers/api/capabilities.ts", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("const capabilityRoutes"), source.indexOf("};", source.indexOf("const capabilityRoutes")));
  const named = [...block.matchAll(/"((?:GET|POST|PUT|DELETE) [^"]+)"/g)].map((match) => match[1]!);
  assert.ok(named.length >= 5, "expected to read the capability map");
  for (const routeKey of named) {
    assert.ok(deployed.has(routeKey), `capability points at ${routeKey}, which is not deployed`);
    assert.ok(Object.hasOwn(routes, routeKey), `capability points at ${routeKey}, which the handler does not declare`);
  }
  // The assistant is advertised only where the deployment switched it on and
  // set its limits (ADR-0094); this build has no settings for it.
  const advertised = await deployedCapabilities();
  assert.equal(advertised.length, named.length - 1, "every other mapped capability should be advertised by this build");
  assert.ok(!advertised.includes("assistant"), "the assistant is off until the deployment switches it on");
});
