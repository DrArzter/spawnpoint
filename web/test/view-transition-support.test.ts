import assert from "node:assert/strict";
import { test } from "node:test";

import { canTransition, runTransition } from "../src/skins/console/ui/transition";

type Globals = { document?: unknown; CSS?: unknown; window?: unknown };

/** A browser with view transitions, transition classes or not, and no wish for less motion. */
function browser(classes: boolean, started: string[]) {
  const scope = globalThis as Globals;
  const kept = { document: scope.document, CSS: scope.CSS, window: scope.window };
  scope.window = { matchMedia: () => ({ matches: false }), setTimeout };
  scope.CSS = { supports: (property: string) => classes && property === "view-transition-class" };
  scope.document = {
    documentElement: { dataset: {} as Record<string, string> },
    startViewTransition: (update: () => Promise<void>) => { started.push("transition"); void update(); return {}; },
  };
  return () => Object.assign(scope, kept);
}

test("A browser with view transitions but no transition classes switches without them", () => {
  const started: string[] = [];
  const restore = browser(false, started);
  try {
    assert.equal(canTransition(), false, "Samsung Internet on an older Chromium drops every rule that names a class");
    let updated = false;
    runTransition("tab", "forward", (arrived) => { updated = true; arrived(); });
    assert.equal(updated, true);
    assert.deepEqual(started, [], "the change happens with no view transition");
  } finally {
    restore();
  }
});

test("A browser with transition classes runs the view transition", () => {
  const started: string[] = [];
  const restore = browser(true, started);
  try {
    assert.equal(canTransition(), true);
    runTransition("tab", "forward", (arrived) => arrived());
    assert.deepEqual(started, ["transition"]);
  } finally {
    restore();
  }
});
