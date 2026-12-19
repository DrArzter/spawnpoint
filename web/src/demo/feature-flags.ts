import type { FlagChange, FlagsView } from "../api/contract";
import { demoSession } from "./data";

// The demo's feature flags (ADR-0127): every capability the demo session
// advertises, one already switched off, and the change that did it.
let off: readonly string[] = ["worldLog"];
let changes: readonly FlagChange[] = [
  { id: "change-4", at: "2026-12-16T09:20:00.000Z", identityId: "identity-owner", displayName: "Demo owner", turnedOff: ["worldLog"], turnedOn: [] },
  { id: "change-3", at: "2026-12-11T18:05:00.000Z", identityId: "identity-owner", displayName: "Demo owner", turnedOff: [], turnedOn: ["consoleGateway", "clientPacks"] },
  { id: "change-2", at: "2026-12-04T21:40:00.000Z", identityId: "identity-owner", displayName: "Demo owner", turnedOff: ["clientPacks"], turnedOn: [] },
  { id: "change-1", at: "2026-11-28T12:00:00.000Z", identityId: "identity-owner", displayName: "Demo owner", turnedOff: ["consoleGateway"], turnedOn: [] },
];

export function demoFlags(): FlagsView {
  return { capabilities: demoSession.capabilities.map((id) => ({ id, off: off.includes(id) })), changes };
}

/** The demo session's capabilities, less those its flags switch off, as GET /session answers. */
export function demoCapabilities(): readonly string[] {
  return demoSession.capabilities.filter((id) => !off.includes(id));
}

export function saveDemoFlags(next: readonly string[]): readonly string[] {
  const known = new Set(demoSession.capabilities);
  const wanted = [...new Set(next)].filter((id) => known.has(id)).sort((a, b) => a.localeCompare(b));
  const turnedOff = wanted.filter((id) => !off.includes(id));
  const turnedOn = off.filter((id) => !wanted.includes(id));
  if (turnedOff.length > 0 || turnedOn.length > 0) {
    const { id, displayName } = demoSession.identity;
    changes = [{ id: `change-${changes.length + 1}`, at: new Date().toISOString(), identityId: id, displayName, turnedOff, turnedOn }, ...changes].slice(0, 10);
  }
  off = wanted;
  return off;
}
