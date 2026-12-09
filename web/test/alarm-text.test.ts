import assert from "node:assert/strict";
import { test } from "node:test";

import { alarmGuide, alarmProblem, alarmText } from "../src/core/alarm-text.ts";
import { entrySeverity } from "../src/core/notification-text.ts";

test("a known alarm reads as its problem: raised, resolved or waiting for data", () => {
  assert.equal(alarmText("spawnpoint-release-reconciler-dangerous-diff", "ALARM"), "Alert: a release that points to something missing.");
  assert.equal(alarmText("spawnpoint-release-reconciler-dangerous-diff", "OK"), "Resolved: a release that points to something missing.");
  assert.equal(alarmText("spawnpoint-egress", "INSUFFICIENT_DATA"), "No data yet: unusual outbound traffic from game hosts.");
});

test("a workflow alarm names its machine and outcome, V1 and V2 alike", () => {
  assert.equal(alarmProblem("spawnpoint-start-server-failed"), "a world that failed to start");
  assert.equal(alarmProblem("spawnpoint-start-server-v2-timed-out"), "a world start that took too long");
  assert.equal(alarmProblem("spawnpoint-world-lifecycle-failed"), "a world change that failed");
  // A named alarm that ends in -failed is not read as a workflow.
  assert.equal(alarmProblem("spawnpoint-backup-retention-failed"), "old backups that could not be cleaned up");
});

test("an alarm this panel does not know keeps its AWS name and state", () => {
  assert.equal(alarmProblem("spawnpoint-something-new-failed"), null);
  assert.equal(alarmText("someone-elses-alarm", "ALARM"), "Alarm someone-elses-alarm is now ALARM.");
});

test("every alarm Terraform declares by name has a plain phrase", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === ".terraform" || name === "tests") return [];
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".tf") ? [path] : [];
  });
  const names = walk(new URL("../../infra", import.meta.url).pathname)
    .flatMap((path) => [...readFileSync(path, "utf8").matchAll(/alarm_name\s*=\s*"(spawnpoint-[a-z0-9-]+)"/g)].map((match) => match[1]));
  assert.ok(names.length > 10, "the scan found the alarms");
  assert.deepEqual(names.filter((name) => alarmProblem(name) === null), []);
  // Each one also says what it means and what to do, so its drawer is never empty.
  assert.deepEqual(names.filter((name) => { const guide = alarmGuide(name); return !guide?.meaning || !guide.steps; }), []);
});

test("a resolved alarm reads as good news; a raised one keeps the router's warning", () => {
  const entry = (state: string) => ({ topic: "alarms.state_changed", severity: "warning" as const, args: { alarm: "spawnpoint-egress", state } });
  assert.equal(entrySeverity(entry("OK")), "success");
  assert.equal(entrySeverity(entry("ALARM")), "warning");
});

test("a workflow alarm points to its own state machine, V2 included", () => {
  assert.equal(alarmGuide("spawnpoint-stop-server-v2-timed-out")?.where, "Step Functions · spawnpoint-stop-server-v2");
  assert.equal(alarmGuide("spawnpoint-release-reconciler-dangerous-diff")?.where, "/aws/lambda/spawnpoint-release-reconciler");
});
