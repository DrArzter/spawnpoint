import "./support/api-environment.ts";

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const { deployedTools } = await import("../src/handlers/api/route-table.ts");
const { mcpTools, mcpToolsFor, PROFILE_TOOL } = await import("../src/handlers/api/mcp.ts");
const { offeredToMcp } = await import("../src/handlers/api/routing.ts");
const { localToolsJson } = await import("../src/handlers/api/tool-catalogue.ts");

const tools = mcpTools(deployedTools());
const byName = new Map(tools.map((tool) => [tool.name, tool]));

test("the local adapter's generated tool list is up to date with the catalogue", async () => {
  const committed = await readFile(new URL("../../mcp/src/tools.generated.json", import.meta.url), "utf8");
  assert.equal(committed, localToolsJson(deployedTools().tools, [PROFILE_TOOL]), "run `npm run export-mcp-tools` in lambdas/ and commit the result");
});

test("MCP offers every read and every reversible write, and no consequential write without a reason (ADR-0125)", () => {
  const catalogue = deployedTools().tools;
  for (const tool of catalogue) {
    const { facts } = tool;
    const offered = byName.has(facts.name);
    assert.equal(offered, offeredToMcp(facts), facts.name);
    if (facts.mcp !== undefined && "off" in facts.mcp) assert.ok(facts.mcp.off.length > 20, `${facts.name} says why MCP leaves it out`);
    if (facts.effect === "write" && facts.consequence === "consequential") {
      assert.equal(offered, facts.mcp !== undefined && "direct" in facts.mcp && facts.mcp.direct.length > 20, `${facts.name} is consequential`);
    }
  }
  // The only consequential write that runs directly is the console, under its gateway's rules.
  assert.deepEqual(tools.filter((tool) => tool.destructive || (!tool.readOnly && catalogueFacts(tool.name)?.consequence === "consequential")).map((tool) => tool.name), ["send_console_command"]);
  // Lists of other people stay in the panel.
  for (const name of ["list_identities", "list_access_candidates", "list_access_invitations", "list_invitation_recipients", "list_world_invitations"]) assert.equal(byName.has(name), false, name);
  // What this change opens: the reversible writes an agent may now make.
  for (const name of ["create_world", "create_preset", "build_release", "save_config_file", "set_whitelist", "update_world_settings", "update_game_settings"]) {
    assert.equal(byName.get(name)?.scope, "spawnpoint.operate", name);
  }
  assert.ok(deployedTools().tools.length > byName.size, "the assistant's catalogue is wider");
});

function catalogueFacts(name: string) {
  const facts = deployedTools().tools.find((tool) => tool.facts.name === name)?.facts;
  return facts?.effect === "write" ? facts : undefined;
}

test("a person sees only the tools their role permits; a call checks again (ADR-0125)", () => {
  const player = { id: "p-1", displayName: "Player", roleId: "player", directGrants: [] };
  const owner = { id: "o-1", displayName: "Owner", roleId: "owner", directGrants: [] };
  const playerTools = new Set(mcpToolsFor(tools, player).map((tool) => tool.name));
  const ownerTools = new Set(mcpToolsFor(tools, owner).map((tool) => tool.name));
  assert.ok(playerTools.has("get_profile"));
  assert.ok(playerTools.size < ownerTools.size, "a player sees fewer tools than the owner");
  for (const name of playerTools) assert.ok(ownerTools.has(name), name);
  assert.equal(ownerTools.size, tools.length, "the owner holds every permission");
  assert.equal(playerTools.has("build_release"), false);
});

test("download tools keep the permissions their web routes have (ADR-0065)", () => {
  assert.equal(byName.get("get_release")?.permission, "release.read");
  assert.equal(byName.get("get_release_mod_link")?.permission, "release.read");
  // A whole save is its own trust, apart from listing which backups exist.
  assert.equal(byName.get("get_backup_download_link")?.permission, "backup.download");
  assert.equal(byName.get("list_world_backups")?.permission, "backup.read");
  for (const name of ["get_release", "get_release_mod_link", "get_backup_download_link"]) {
    assert.equal(byName.get(name)?.scope, "spawnpoint.read");
    assert.equal(byName.get(name)?.readOnly, true);
  }
  assert.deepEqual(byName.get("get_backup_download_link")?.inputSchema.required, ["gameId", "worldId", "key"]);
  assert.deepEqual(byName.get("get_release_mod_link")?.inputSchema.required, ["gameId", "presetId", "version", "sha256"]);
});

test("spend reaches an agent only for a holder of cost.read, as a read", () => {
  const spend = byName.get("get_spend");
  assert.equal(spend?.permission, "cost.read");
  assert.equal(spend?.scope, "spawnpoint.read");
  assert.equal(spend?.readOnly, true);
});

test("the console reaches an agent as the person, under the panel's permission (ADR-0063)", () => {
  const send = byName.get("send_console_command");
  const read = byName.get("get_console_result");
  assert.equal(send?.permission, "console.use");
  assert.equal(send?.scope, "spawnpoint.operate");
  // Marked as a change that may destroy, so a client asks before each call.
  assert.equal(send?.readOnly, false);
  assert.equal(send?.destructive, true);
  assert.deepEqual(send?.inputSchema.required, ["gameId", "worldId", "command"]);
  assert.equal(read?.permission, "console.use");
  assert.equal(read?.scope, "spawnpoint.read");
  assert.equal(read?.readOnly, true);
  // Every other tool MCP offers changes nothing it cannot undo.
  assert.deepEqual(tools.filter((tool) => tool.destructive).map((tool) => tool.name), ["send_console_command"]);
});
