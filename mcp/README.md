# Spawnpoint MCP

An agent reaches Spawnpoint through MCP in two ways: the remote endpoint of a deployment, or a local stdio adapter for
work in this repository. Neither bypasses the API. Every tool runs as the connected person and passes the same
permission checks as the panel ([ADR-0061](../docs/adr/0061-connect-agents-through-oauth.md)).

## Which tools

A tool is not written here. Each API route declares its tool beside it
([ADR-0095](../docs/adr/0095-every-route-declares-its-tool-once.md)), and the list is derived from the route table.
`mcp/src/tools.generated.json` is the generated list. After you change a route's tool, run
`npm run export-mcp-tools` in `lambdas/` and commit the file; a Lambda test fails when it is stale.

What MCP offers is one rule, `offeredToMcp` in `lambdas/src/handlers/api/routing.ts`
([ADR-0125](../docs/adr/0125-mcp-offers-every-tool-a-person-may-call-by-its-consequence.md)):

- A read is offered. A write that the person can take back in the panel is offered.
- A consequential write is not offered, unless its route says why it may run directly. Consequential means it loses
  data, ends or grants access, replaces what players run, or reaches someone outside.
- Lists of other people stay in the panel.

The remote endpoint lists only the tools the person's permissions allow. The stdio adapter lists every tool, and the
API refuses a call the person may not make.

## Connect to a deployment

Add the deployment's MCP address to an OAuth-capable client. For the owner's deployment it is
`https://api.spawnpoint.drarzter.dev/mcp`. For Codex:

```sh
codex mcp add spawnpoint \
  --url https://api.spawnpoint.drarzter.dev/mcp \
  --oauth-resource https://api.spawnpoint.drarzter.dev/mcp \
  --oauth-client-registration dcr
```

If the browser was closed before approval, start the login again:

```sh
codex mcp login spawnpoint --oauth-client-registration dcr --scopes spawnpoint.read,spawnpoint.operate
```

The client opens Spawnpoint in the browser. Sign in, review the access and press **Allow**. No password or cookie is
copied. The two scopes only limit the connection further; the person's live permissions decide every call.

## Local stdio adapter

```sh
cd mcp
npm ci
npm run build
```

Set the API and panel addresses, then one way to sign in:

```sh
export SPAWNPOINT_API_URL=https://api.spawnpoint.drarzter.dev
export SPAWNPOINT_PANEL_URL=https://spawnpoint.drarzter.dev
export SPAWNPOINT_EMAIL=you@example.com
export SPAWNPOINT_PASSWORD='...'
```

The adapter signs in at start, keeps the session cookie in memory only, and signs in again when the session expires.
Or set `SPAWNPOINT_SESSION_COOKIE` to the value of an existing `__Host-spawnpoint.session` cookie; a copied cookie
cannot be renewed.

Do not commit credentials or write them into an MCP configuration file. Give them through the client's secret store.

```sh
claude mcp add --transport stdio spawnpoint -- node "$PWD/mcp/dist/server.js"   # Claude Code
codex mcp add spawnpoint -- node "$PWD/mcp/dist/server.js"                      # Codex
```
