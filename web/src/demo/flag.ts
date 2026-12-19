import { CONSOLE_HOME_HASH } from "../routing";

const FLAG_KEY = "spawnpoint.demo";

function readFlag(): boolean {
  const query = new URLSearchParams(window.location.search);
  // `?preview` stays an alias so older links and the dev fixtures keep working.
  const asked = query.has("demo") || query.has("preview");
  try {
    if (asked) window.sessionStorage.setItem(FLAG_KEY, "1");
    return asked || window.sessionStorage.getItem(FLAG_KEY) === "1";
  } catch {
    // Storage is blocked; the query string alone still carries the mode.
    return asked;
  }
}

/** In-memory mode: no network call leaves the tab, and nothing survives a reload. */
export const demoEnabled = readFlag();

/** `?fixture=stress` seeds the demo at the form limits (web/tools/ui-audit). */
export function demoFixture(): string | null {
  return new URLSearchParams(window.location.search).get("fixture");
}

/** `?session=out` starts the demo signed out, so the front door's own pages, Join among them, can be seen (the UI gate). */
export function demoSignedOut(): boolean {
  return new URLSearchParams(window.location.search).get("session") === "out";
}

/** `?drift` lets players come and go on the running sessions, so the demo shows counts that change. Off by default: the UI gate reads a still demo. */
export function demoDrift(): boolean {
  return new URLSearchParams(window.location.search).has("drift");
}

export type DemoOperation ="promotion" | "running" | "failed";

/**
 * `?operation=` seeds a promotion on the Creative world: `promotion` runs the
 * steps and ends, `running` holds at one step for a screenshot or the UI
 * gate, `failed` ends at once with a long cause (web/tools/ui-audit).
 */
export function demoOperation(): DemoOperation | null {
  const asked = new URLSearchParams(window.location.search).get("operation");
  return asked === "promotion" || asked === "running" || asked === "failed" ? asked : null;
}

export type DemoFailureCall = "backups" | "worlds" | "versions" | "spend" | "collections";

/**
 * `?failure=forbidden.backups` or `?failure=unavailable.worlds` makes one demo
 * call fail the way the API does, so the UI gate can open the forbidden and
 * unavailable states (web/tools/ui-audit). `null` means the call succeeds.
 */
export function demoFailure(call: DemoFailureCall): "forbidden" | "unavailable" | null {
  const [kind, target] = (new URLSearchParams(window.location.search).get("failure") ?? "").split(".");
  return target === call && (kind === "forbidden" || kind === "unavailable") ? kind : null;
}

/**
 * `?stage=<chapter>` holds the front door's stage still on one chapter, and the UI gate's `?probe` on every visit
 * holds it on the running session: the gate reads a still page, as it reads a still demo.
 */
export function stageHold(): string | null {
  const query = new URLSearchParams(window.location.search);
  return query.get("stage") ?? (query.has("probe") ? "play" : null);
}

/** The demo's address; `hash` names the page it opens at, the console's home when left out. */
export function demoUrl(hash: string = CONSOLE_HOME_HASH): string {
  return `${window.location.pathname}?demo${hash}`;
}

export function clearDemoFlag(): void {
  try {
    window.sessionStorage.removeItem(FLAG_KEY);
  } catch {
    // Nothing stored, nothing to clear.
  }
}

/**
 * How long a demo answer takes. A call is quick; the two answers the panel
 * boots on (the session, the first snapshot) take long enough for the boot
 * screens to be seen, which is what a demo is for. `?latency=` overrides
 * both, and `?latency=0` makes everything immediate, which is how the UI
 * audit reaches the pages rather than the boot card.
 */
const BOOT_LATENCY_MS = 700;
const CALL_LATENCY_MS = 140;

function requestedLatency(): number | null {
  const raw = new URLSearchParams(window.location.search).get("latency");
  if (raw === null) return null;
  const requested = Number(raw);
  return Number.isFinite(requested) && requested >= 0 ? Math.min(requested, 5000) : null;
}

export async function demoLatency(kind: "call" | "boot" = "call"): Promise<void> {
  const delay = requestedLatency() ?? (kind === "boot" ? BOOT_LATENCY_MS : CALL_LATENCY_MS);
  if (delay === 0) return;
  await new Promise((resolve) => window.setTimeout(resolve, delay));
}
