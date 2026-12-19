// The console's gateway and record ports (lambdas/src/handlers/api/README.md "Ports and wiring").

import type { ConsoleEntry, ConsoleStatus } from "../../../contract/console.ts";

export type { ConsoleEntry, ConsoleStatus };
/*
 * The console gateway (ADR-0063): what an operator may type, and what the
 * host's answer means. Pure, so the rules are tested without AWS.
 */

import { redactAddresses } from "../domain/addresses.ts";
import hostOutput from "../../../server/scripts/host-output.json" with { type: "json" };
import { findGameModule } from "./game-modules.ts";

export const MAX_CONSOLE_COMMAND_LENGTH = 256;
/** What one recorded reply keeps; a game can answer with pages. */
export const CONSOLE_OUTPUT_LIMIT = 4000;
/** How long the record of a command is kept: long enough to answer "who ran that". */
export const CONSOLE_RECORD_DAYS = 90;

// A command that ends the game outside its lifecycle skips the verified backup
// and leaves the record saying the session still runs. Stop is a verb of the
// world page; the console refuses it. Each game's manifest lists its own such
// commands (ADR-0090); a leading slash is ignored, as some games use one.

export type ConsoleCommandCheck =
  | Readonly<{ ok: true; command: string }>
  | Readonly<{ ok: false; reason: "invalid_command" | "lifecycle_command" }>;

export function checkConsoleCommand(gameId: string, raw: unknown): ConsoleCommandCheck {
  if (typeof raw !== "string") return { ok: false, reason: "invalid_command" };
  const command = raw.trim();
  // One line of text, as the host also insists on.
  if (command.length === 0 || command.length > MAX_CONSOLE_COMMAND_LENGTH || /[\u0000-\u001f\u007f]/.test(command)) {
    return { ok: false, reason: "invalid_command" };
  }
  // A leading dash would reach the RCON client as an option of its own, not as the game's command.
  if (command.startsWith("-")) return { ok: false, reason: "invalid_command" };
  const rules = findGameModule(gameId)?.console;
  if (rules !== undefined && runsLifecycleCommand(command, rules.lifecycleCommands, rules.chainWords)) return { ok: false, reason: "lifecycle_command" };
  return { ok: true, command };
}

// The command itself, or one a chain word runs (`execute as @a run stop`), in
// any namespace (`minecraft:stop`), with or without a slash.
function runsLifecycleCommand(command: string, lifecycle: readonly string[], chainWords: readonly string[]): boolean {
  const words = command.toLowerCase().split(/\s+/).map((word) => word.replace(/^\/+/, "").replace(/^[a-z0-9_.-]+:/, ""));
  return words.some((word, index) => lifecycle.includes(word) && (index === 0 || chainWords.includes(words[index - 1]!)));
}

export function encodeConsoleCommand(command: string): string {
  return Buffer.from(command, "utf8").toString("base64");
}


export type ConsoleInvocation = Readonly<{
  status: string;
  responseCode: number | null;
  output: string;
  error: string;
}>;

/** The host a world's ready session runs on, as the console gateway addresses it. */
export type ConsoleTarget = Readonly<{ hostId: string; worldId: string; slot: string }>;

/**
 * The console gateway's port (ADR-0063): one fixed document per purpose on
 * the world's host. A command is sent and answered later; nothing waits.
 */
export type ConsoleGateway = Readonly<{
  send: (target: ConsoleTarget, encodedCommand: string) => Promise<string>;
  read: (commandId: string, hostId: string) => Promise<ConsoleInvocation>;
  /** Asks the host to write the world's whitelist from its record and reload it (ADR-0066). */
  reloadWhitelist: (target: ConsoleTarget) => Promise<string>;
  /** Asks the host for the world's recent log (ADR-0094); read the answer with `read`. */
  readLog: (target: ConsoleTarget) => Promise<string>;
}>;

/** One command as the console keeps it: the entry the panel shows, and where it ran. */
export type ConsoleRecord = Readonly<{
  entry: ConsoleEntry;
  gameId: string;
  sessionId: string;
  hostId: string;
  agentClientId: string | null;
}>;

/** Where the console keeps its commands (ADR-0063), for CONSOLE_RECORD_DAYS. */
export type ConsoleRecords = Readonly<{
  append: (record: ConsoleRecord) => Promise<void>;
  /** The world's most recent commands of this game, newest first, with the host a pending one ran on. */
  recent: (gameId: string, worldId: string, limit: number) => Promise<readonly Readonly<{ entry: ConsoleEntry; hostId: string | null }>[]>;
  /** Records a pending command's answer. A command another reader settled first keeps that answer. */
  settle: (entry: ConsoleEntry, result: Readonly<{ status: ConsoleStatus; output: string | null }>) => Promise<void>;
}>;

// A reply is kept for every console reader: no player's address stays in it (`banlist ips`).
function clip(text: string): string {
  const trimmed = redactAddresses(text).trimEnd();
  return trimmed.length > CONSOLE_OUTPUT_LIMIT ? `${trimmed.slice(0, CONSOLE_OUTPUT_LIMIT)}\n…` : trimmed;
}

// The exit codes that mean the console cannot be used here, as the host and
// the console document define them (server/scripts/host-output.json).
const UNAVAILABLE: ReadonlySet<number> = new Set(hostOutput.console.unavailable);

/** What an SSM invocation of the console document says, in the console's words. */
export function consoleResult(invocation: ConsoleInvocation): Readonly<{ status: ConsoleStatus; output: string | null }> {
  return invocationResult(invocation, UNAVAILABLE);
}

/** What an SSM invocation of a fixed document says; `unavailable` are the exit codes that mean it cannot run here. */
export function invocationResult(invocation: ConsoleInvocation, unavailable: ReadonlySet<number>): Readonly<{ status: ConsoleStatus; output: string | null }> {
  switch (invocation.status) {
    case "Pending":
    case "InProgress":
    case "Delayed":
      return { status: "pending", output: null };
    case "Success":
      return { status: "succeeded", output: clip(invocation.output) };
    case "TimedOut":
    case "Cancelled":
      return { status: "timed_out", output: null };
    default:
      if (invocation.responseCode !== null && unavailable.has(invocation.responseCode)) {
        return { status: "unavailable", output: clip(invocation.output || invocation.error) };
      }
      return { status: "failed", output: clip(invocation.output || invocation.error) };
  }
}


/** A console record from the access table, as the API answers it. */
export function consoleEntryFromItem(item: Readonly<Record<string, unknown>>): ConsoleEntry {
  const text = (key: string) => (typeof item[key] === "string" ? item[key] as string : "");
  return {
    id: text("command_id"),
    at: text("created_at"),
    identityId: text("identity_id"),
    displayName: typeof item.display_name === "string" ? item.display_name : null,
    agent: typeof item.agent_name === "string" ? item.agent_name : null,
    worldId: text("world_id"),
    command: text("command"),
    status: (text("status") || "pending") as ConsoleStatus,
    output: typeof item.output === "string" ? item.output : null,
  };
}
