import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createServer } from "../dist/server.js";

test("the MCP contract advertises the generated tool set and routes calls through the API client", async () => {
  const calls = [];
  const api = { request: async (path, init) => {
    calls.push({ path, init });
    return { identity: { id: "owner-1", roleId: "owner" } };
  } };
  const server = createServer(api);
  const client = new Client({ name: "spawnpoint-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const tools = await client.listTools();
  // The list is the catalogue's rule (ADR-0125); lambdas/test/mcp-tools.test.ts checks the file against it.
  const declared = JSON.parse(await readFile(new URL("../src/tools.generated.json", import.meta.url), "utf8"));
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), declared.map((tool) => tool.name).sort());
  for (const name of ["get_profile", "start_world", "send_console_command", "save_config_file"]) assert.ok(tools.tools.some((tool) => tool.name === name), name);
  for (const name of ["wipe_world", "purge_world", "list_identities"]) assert.equal(tools.tools.some((tool) => tool.name === name), false, name);
  assert.equal(tools.tools.find((tool) => tool.name === "get_profile")?.annotations?.readOnlyHint, true);
  assert.equal(tools.tools.find((tool) => tool.name === "start_world")?.annotations?.readOnlyHint, false);

  const profile = await client.callTool({ name: "get_profile", arguments: {} });
  assert.deepEqual(profile.structuredContent, { data: { identity: { id: "owner-1", roleId: "owner" } } });
  assert.deepEqual(calls, [{ path: "/me", init: undefined }]);

  await client.close();
  await server.close();
});

test("download tools ask the API for a link: a mod by its digest, a backup by its key", async () => {
  const calls = [];
  const api = { request: async (path, init) => {
    calls.push({ path, init });
    return { url: "https://example.invalid/link" };
  } };
  const server = createServer(api);
  const client = new Client({ name: "spawnpoint-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const sha256 = "a".repeat(64);
  await client.callTool({ name: "get_release", arguments: { gameId: "minecraft", presetId: "industrial", version: "1.2" } });
  await client.callTool({ name: "get_release_mod_link", arguments: { gameId: "minecraft", presetId: "industrial", version: "1.2", sha256 } });
  await client.callTool({ name: "get_backup_download_link", arguments: { gameId: "minecraft", worldId: "minecraft-rostik-12345678", key: "worlds/minecraft-rostik-12345678/archives/a.tar.zst" } });
  assert.deepEqual(calls, [
    { path: "/games/minecraft/presets/industrial/releases/1.2", init: undefined },
    { path: `/games/minecraft/presets/industrial/releases/1.2/mods/${sha256}`, init: undefined },
    {
      path: "/games/minecraft/worlds/minecraft-rostik-12345678/backups/download",
      init: { method: "POST", body: JSON.stringify({ key: "worlds/minecraft-rostik-12345678/archives/a.tar.zst" }) },
    },
  ]);

  // A digest that is not one never reaches the API.
  const refused = await client.callTool({ name: "get_release_mod_link", arguments: { gameId: "minecraft", presetId: "industrial", version: "1.2", sha256: "../../x" } });
  assert.equal(refused.isError, true);
  assert.equal(calls.length, 3);

  await client.close();
  await server.close();
});

test("the console tool sends one command, and the result tool reads that command's answer by its id", async () => {
  const calls = [];
  const api = { request: async (path, init) => {
    calls.push({ path, init });
    if (init?.method === "POST") return { entry: { id: "c2", status: "pending" } };
    if (path.endsWith("/c9")) throw new Error("This command is not among the world's recent commands.");
    return { entry: { id: "c2", status: "succeeded", output: "Saved the game" } };
  } };
  const server = createServer(api);
  const client = new Client({ name: "spawnpoint-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const tools = await client.listTools();
  assert.equal(tools.tools.find((tool) => tool.name === "send_console_command")?.annotations?.destructiveHint, true);

  const path = "/games/minecraft/worlds/minecraft-rostik-12345678/console";
  await client.callTool({ name: "send_console_command", arguments: { gameId: "minecraft", worldId: "minecraft-rostik-12345678", command: "save-all" } });
  const answer = await client.callTool({ name: "get_console_result", arguments: { gameId: "minecraft", worldId: "minecraft-rostik-12345678", commandId: "c2" } });
  assert.deepEqual(answer.structuredContent, { data: { entry: { id: "c2", status: "succeeded", output: "Saved the game" } } });
  const missing = await client.callTool({ name: "get_console_result", arguments: { gameId: "minecraft", worldId: "minecraft-rostik-12345678", commandId: "c9" } });
  assert.equal(missing.isError, true);
  assert.deepEqual(calls, [
    { path, init: { method: "POST", body: JSON.stringify({ command: "save-all" }) } },
    { path: `${path}/c2`, init: undefined },
    { path: `${path}/c9`, init: undefined },
  ]);

  await client.close();
  await server.close();
});

test("every generated tool names the route the adapter calls, and a call fills it from the arguments", async () => {
  const { readFile } = await import("node:fs/promises");
  const { apiCall } = await import("../dist/server.js");
  const declared = JSON.parse(await readFile(new URL("../src/tools.generated.json", import.meta.url), "utf8"));
  for (const tool of declared) assert.match(tool.route, /^(GET|POST|PUT|DELETE) \//, tool.name);
  const hosts = declared.find((tool) => tool.name === "get_host_metrics");
  assert.deepEqual(apiCall(hosts, { hostId: "i-1", range: "6h" }), { path: "/hosts/i-1/metrics?range=6h" });
  assert.deepEqual(apiCall(hosts, { instanceId: "i-1" }), { path: "/hosts/i-1/metrics" }, "the old name still works");
});
