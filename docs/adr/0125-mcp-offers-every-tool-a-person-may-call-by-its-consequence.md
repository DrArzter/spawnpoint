# ADR-0125 — MCP offers every tool a person may call, by its consequence

- Status: Accepted
- Date: 2026-12-18
- Milestone: M6
- Builds on: [ADR-0060](0060-expose-control-plane-through-a-local-mcp-adapter.md) (the MCP adapter, and no
  consequential tool without a confirmation contract), [ADR-0061](0061-connect-agents-through-oauth.md) (scopes),
  [ADR-0095](0095-every-route-declares-its-tool-once.md) (a route declares its tool once),
  [ADR-0096](0096-the-assistant-reads-as-the-owner-and-proposes-writes.md) (the assistant proposes writes)

## Context

Every route declares its tool once (ADR-0095), and the assistant sees all of them. MCP sees only the tools a feature
marked `mcp: true`: 15 of 45. Nobody marked the features that came later, so an agent cannot read a config file, a
release diff or a world's metrics, although the person behind it can in the panel. The list grows only when someone
remembers it.

ADR-0060 keeps consequential tools off MCP until they have a confirmation contract. That rule stays. The question is
which tools it covers, and that is a fact of each tool, not of a list.

## Decision

**Every tool declares what a call does.** `effect: "read"`, or `effect: "write"` with a `consequence`:

- `reversible`: the person can take it back from the panel. Start and stop a world, create a world or a preset, build a
  release, change a world's settings, game settings or whitelist, save a config file (the earlier text stays).
- `consequential`: it loses data, grants or ends access, replaces what players run, or reaches someone outside. Wipe,
  purge, restore, archive, promote, retire, delete a preset or a host, reset a config file, every role and person
  change, and every invitation (it sends an email). A `destructive` tool is always consequential.

The type requires `consequence` on every write, so a new tool cannot leave it out.

**MCP offers a tool by that fact** (`offeredToMcp` in `routing.ts`):

- Every read and every reversible write is offered.
- A consequential write is not offered, until it can become a proposal the person confirms in the panel (the next
  decision; ADR-0096 has the mechanism).
- An exception carries its reason in the route: `mcp: { off: "…" }` leaves a tool out, `mcp: { direct: "…" }` offers a
  consequential one directly. Two exceptions exist:
  - Lists of other people (`list_identities`, `list_access_candidates`, `list_access_invitations`,
    `list_invitation_recipients`, `list_world_invitations`) stay off. Their names and email addresses are personal data
    that an agent does not need (data minimisation).
  - `send_console_command` stays direct, as since ADR-0063: the gateway refuses lifecycle commands and records each
    command with its person and its client.

**A person sees only the tools they may call.** The hosted endpoint's `tools/list` shows the tools whose permission the
person holds, so a player's agent sees a player's tools. A tool beyond the token's scope stays listed with its
`securitySchemes`, so a client can ask for the scope. Each call still checks the scope and the permission. The local
stdio adapter registers its tools before it signs in, so it lists all of them; the API refuses a call the person may not
make.

## Consequences

- MCP offers 34 tools in place of 15, and a new feature's tool reaches MCP the day it ships.
- New for agents: the reads of releases, metrics, operations, the console's history, config files and the whitelist,
  and the reversible writes above, each under the `spawnpoint.operate` scope.
- Nobody gains access: every tool runs the route's own permission check, as the panel does.
- `lambdas/test/mcp-tools.test.ts` fails when MCP offers a tool the rule does not, when an exception has no reason, or
  when a destructive tool is not consequential.
- Open: consequential writes as proposals the person confirms in the panel; the local adapter listing by the person's
  permissions.
