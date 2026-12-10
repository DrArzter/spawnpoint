import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { withoutOperationRecord } from "./support/operation-record-states.ts";

type State = {
  Type: string;
  Next?: string;
  End?: boolean;
  Default?: string;
  Resource?: string;
  Parameters?: Record<string, unknown>;
  Choices?: Array<Record<string, unknown>>;
  Catch?: Array<{ Next: string }>;
};

type Definition = {
  StartAt: string;
  QueryLanguage: string;
  States: Record<string, State>;
};

function state(definition: Definition, name: string): State {
  const result = definition.States[name];
  assert.ok(result, `missing state: ${name}`);
  return result;
}

async function loadDefinition(): Promise<Definition> {
  const url = new URL("../../workflows/start-server-v2.asl.json.tftpl", import.meta.url);
  const template = await readFile(url, "utf8");
  const rendered = template
    .replaceAll("${allowed_instance_types}", JSON.stringify(["m7i-flex.*", "r7i.*"]))
    .replaceAll(/\$\{[^}]+\}/g, "arn:aws:test:eu-central-1:123456789012:resource");
  return withoutOperationRecord(JSON.parse(rendered) as Definition);
}

function targets(state: State): string[] {
  return [
    state.Next,
    state.Default,
    ...(state.Choices ?? []).map((choice) => choice.Next as string | undefined),
    ...(state.Catch ?? []).map((handler) => handler.Next),
  ].filter((value): value is string => Boolean(value));
}

test("V2 start wrapper is a closed, reachable graph", async () => {
  const definition = await loadDefinition();
  const reachable = new Set<string>();
  const queue = [definition.StartAt];

  while (queue.length > 0) {
    const name = queue.shift()!;
    if (reachable.has(name)) continue;
    const state = definition.States[name];
    assert.ok(state, `reachable state is missing: ${name}`);
    reachable.add(name);
    queue.push(...targets(state));
  }

  assert.deepEqual([...reachable].sort(), Object.keys(definition.States).sort());
});

test("V2 start owns lifecycle around the accepted V1 host operation", async () => {
  const definition = await loadDefinition();

  assert.equal(definition.QueryLanguage, "JSONPath");
  assert.equal(state(definition, "Acquire Start Lease").Resource, "arn:aws:states:::lambda:invoke");
  assert.equal(state(definition, "Start Accepted V1").Resource, "arn:aws:states:::states:startExecution.sync:2");
  assert.equal(state(definition, "Start Accepted V1").Next, "Route Bookkeeping");
  assert.equal(state(definition, "Route Bookkeeping").Default, "Describe Host");
  assert.deepEqual(
    state(definition, "Route Bookkeeping").Choices?.map((choice) => [choice.StringEquals, choice.Next]),
    [["shared", "Mark Session Ready"], ["fleet", "Mark Session Ready"]],
    "placed sessions must not reserve the unrelated configured host",
  );
  assert.equal(state(definition, "Reserve Slot Zero").Next, "Mark Session Ready");
  // The release a start proved is recorded between the two, and a world with
  // no generation to record against skips it. Neither path may leave the lease
  // held, so both land on the same release.
  // The session's host is recorded for the metrics history first (best effort).
  assert.equal(state(definition, "Mark Session Ready").Next, "Record Session Host");
  assert.equal(state(definition, "Record Session Host").Next, "Route Release Commit");
  assert.equal(state(definition, "Route Release Commit").Default, "Release Start Lease");
  assert.equal(state(definition, "Commit Active Release").Next, "Release Start Lease");
  assert.equal(state(definition, "Commit Active Release").Catch?.[0]?.Next, "Release Start Lease");
  assert.equal(state(definition, "Release Start Lease").Next, "Start Session Watchdog");
  assert.equal(state(definition, "Start Session Watchdog").Resource, "arn:aws:states:::aws-sdk:sfn:startExecution");
  assert.equal(state(definition, "Start Session Watchdog").Next, "Ready");
  assert.equal(state(definition, "Start Session Watchdog").Catch?.[0]?.Next, "Acquire Watchdog Compensation Lease");
  assert.equal(state(definition, "Acquire Watchdog Compensation Lease").Next, "Begin Compensating Stop");
});

test("a failed V1 start is durably stopped before lifecycle is cleared", async () => {
  const definition = await loadDefinition();

  assert.equal(state(definition, "Start Accepted V1").Catch?.[0]?.Next, "Begin Compensating Stop");
  assert.equal(state(definition, "Begin Compensating Stop").Next, "Stop Accepted V1");
  assert.equal(state(definition, "Stop Accepted V1").Resource, "arn:aws:states:::states:startExecution.sync:2");
  assert.equal(
    (state(definition, "Stop Accepted V1").Parameters?.Input as Record<string, unknown>)["worldId.$"],
    "$.request.worldId",
  );
  // ADR-0102: the session volume is released after the verified stop, and the release only ever goes on to the mark.
  assert.equal(state(definition, "Stop Accepted V1").Next, "Route Session Volume Release After Failed Start");
  assert.equal(state(definition, "Route Session Volume Release After Failed Start").Default, "Mark Compensated Session Stopped");
  assert.equal(state(definition, "Mark Compensated Session Stopped").Next, "Close Compensated Session History");
  assert.equal(state(definition, "Close Compensated Session History").Next, "Release Compensated Placement", "a failed start must not free its host before the game is stopped");
  assert.equal(state(definition, "Release Compensated Placement").Next, "Release Compensating Lease");
  assert.equal(state(definition, "Release Compensating Lease").Next, "Route Compensated Fleet Drain");
  assert.equal(state(definition, "Route Compensated Fleet Drain").Choices?.[1]?.Next, "Start Compensated Host Drain");
  assert.equal(state(definition, "Start Compensated Host Drain").Next, "Start Failed And Compensated");
  assert.equal(state(definition, "Start Failed And Compensated").Type, "Fail");
});

test("a failed verified compensation force-stops the billed host with a bounded poll", async () => {
  const definition = await loadDefinition();

  assert.equal(state(definition, "Stop Accepted V1").Catch?.[0]?.Next, "Force Stop Failed Start Host");
  assert.equal(state(definition, "Force Stop Failed Start Host").Resource, "arn:aws:states:::aws-sdk:ec2:stopInstances");
  assert.deepEqual(state(definition, "Force Stop Failed Start Host").Parameters, {
    "InstanceIds.$": "States.Array($.request.placed.hostId)",
  });
  assert.equal(state(definition, "Describe Forced Stop Host").Resource, "arn:aws:states:::aws-sdk:ec2:describeInstances");
  // 2026-11-27: a one-time Spot host refuses StopInstances; a fleet host is terminated instead.
  assert.equal(state(definition, "Force Stop Failed Start Host").Catch?.[0]?.Next, "Route Unstoppable Host");
  assert.deepEqual(state(definition, "Route Unstoppable Host").Choices, [{ Variable: "$.request.placement", StringEquals: "fleet", Next: "Terminate Unstoppable Fleet Host" }]);
  assert.equal(state(definition, "Route Unstoppable Host").Default, "Start Compensation Failed", "the configured host is never terminated");
  assert.equal(state(definition, "Terminate Unstoppable Fleet Host").Resource, "arn:aws:states:::aws-sdk:ec2:terminateInstances");
  assert.deepEqual(state(definition, "Terminate Unstoppable Fleet Host").Parameters, { "InstanceIds.$": "States.Array($.request.placed.hostId)" });
  // 2026-12-10: a terminated host is waited for and the session ends as stopped; only a refused termination fails the compensation.
  assert.equal(state(definition, "Terminate Unstoppable Fleet Host").Next, "Wait Before Forced Stop Poll");
  assert.equal(state(definition, "Terminate Unstoppable Fleet Host").Catch?.[0]?.Next, "Start Compensation Failed");
  const forcedStopped = state(definition, "Forced Stop Host Stopped").Choices?.[0] as { Or?: { StringEquals?: string }[]; Next?: string } | undefined;
  assert.deepEqual(forcedStopped?.Or?.map((rule) => rule.StringEquals), ["stopped", "terminated"]);
  assert.equal(forcedStopped?.Next, "Mark Forced Session Stopped");
  assert.equal(state(definition, "Forced Stop Host Stopped").Default, "Increment Forced Stop Poll");
  assert.equal(state(definition, "Increment Forced Stop Poll").Next, "Forced Stop Poll Limit Reached");
  assert.equal(state(definition, "Forced Stop Poll Limit Reached").Default, "Wait Before Forced Stop Poll");
  assert.equal(state(definition, "Mark Forced Session Stopped").Next, "Close Forced Session History");
  assert.equal(state(definition, "Close Forced Session History").Next, "Release Forced Placement");
  assert.equal(state(definition, "Release Forced Placement").Next, "Release Forced Compensation Lease");
  assert.equal(state(definition, "Release Forced Compensation Lease").Next, "Route Forced Fleet Drain");
  assert.equal(state(definition, "Route Forced Fleet Drain").Choices?.[1]?.Next, "Start Forced Host Drain");
  assert.equal(state(definition, "Start Forced Host Drain").Next, "Start Failed Host Forced Stopped");
  assert.equal(state(definition, "Start Failed Host Forced Stopped").Type, "Fail");
});

test("a failed Fleet start drains an emptied launched host and never hides a failed handoff", async () => {
  const definition = await loadDefinition();
  // `as const` keeps these tuples: without it the array is `string[]` and every
  // destructured name is `string | undefined`, which is what `noUncheckedIndexedAccess`
  // is for and what made this file the one thing `tsc` refused.
  for (const [release, route, drain] of [
    ["Release Compensated Placement", "Route Compensated Fleet Drain", "Start Compensated Host Drain"],
    ["Release Forced Placement", "Route Forced Fleet Drain", "Start Forced Host Drain"],
  ] as const) {
    const payload = state(definition, release).Parameters?.Payload as Record<string, unknown>;
    assert.equal(payload.action, "releasePlacement");
    assert.equal(payload["hostId.$"], "$.request.placed.hostId");
    assert.equal(payload["sessionId.$"], "$.request.sessionId");
    assert.equal(state(definition, release).Catch?.[0]?.Next, route === "Route Compensated Fleet Drain"
      ? "Release Compensating Lease" : "Release Forced Compensation Lease");
    assert.equal(state(definition, route).Choices?.[0]?.Next, "Start Compensation Host Not Drained");
    assert.match(JSON.stringify(state(definition, route).Choices?.[1]), /draining.*launched/);
    assert.equal(state(definition, drain).Resource, "arn:aws:states:::aws-sdk:sfn:startExecution");
    assert.equal(state(definition, drain).Catch?.[0]?.Next, "Start Compensation Host Not Drained");
    const input = state(definition, drain).Parameters?.Input as Record<string, unknown>;
    assert.equal(input["hostId.$"], "$.request.placed.hostId");
    assert.equal(input.immediate, true, "a failed start must not leave a useless Fleet host warm for the normal grace period");
  }
  assert.equal(state(definition, "Start Compensation Host Not Drained").Type, "Fail");
});

test("the lifecycle records which world owns the active shared-host session", async () => {
  const definition = await loadDefinition();
  const payload = state(definition, "Begin Session").Parameters?.Payload as Record<string, unknown>;
  assert.equal(payload["worldId.$"], "$.request.worldId");
});

test("the ready mark carries the host's address into the lifecycle record", async () => {
  const definition = await loadDefinition();
  const payload = state(definition, "Mark Session Ready").Parameters?.Payload as Record<string, unknown>;
  assert.equal(payload["connectionAddress.$"], "$.hostStart.Output.connectionAddress");
});

test("V2 passes the host's address through instead of echoing the request's", async () => {
  const definition = await loadDefinition();
  const parameters = (name: string): Record<string, any> => (state(definition, name) as Record<string, any>).Parameters;
  const nested = parameters("Start Accepted V1").Input as Record<string, string>;
  assert.ok(!("connectionAddress.$" in nested), "the nested V1 request carries no address");
  assert.equal(nested["worldId.$"], "$.request.worldId");
  const ready = parameters("Ready");
  assert.equal(ready["connectionAddress.$"], "$.hostStart.Output.connectionAddress");
  assert.equal(ready["connectivity.$"], "$.hostStart.Output.connectivity");
  assert.ok(!JSON.stringify(definition).includes("$.request.connectionAddress"));
});

test("placement bookkeeping records the host and slot zero, and never fails a start that succeeded", async () => {
  const definition = await loadDefinition();
  const chain = ["Describe Host", "Describe Host Shape", "Register Host", "Reserve Slot Zero"];
  for (const [index, name] of chain.entries()) {
    const current = state(definition, name);
    assert.equal(current.Next, chain[index + 1] ?? "Mark Session Ready");
    // Read by nobody yet (ADR-0054, phase 5): a failure lands the start where it was going anyway.
    assert.equal(current.Catch?.[0]?.Next, "Mark Session Ready", `${name} fails open`);
  }
  assert.equal(state(definition, "Describe Host").Resource, "arn:aws:states:::aws-sdk:ec2:describeInstances");
  assert.equal(state(definition, "Describe Host Shape").Resource, "arn:aws:states:::aws-sdk:ec2:describeInstanceTypes");
  const register = state(definition, "Register Host").Parameters?.Payload as Record<string, unknown>;
  assert.equal(register.action, "registerHost");
  assert.equal(register["hostId.$"], "$.request.instanceId");
  assert.equal((register.shape as Record<string, unknown>)["memoryMiB.$"], "$.host.shape.memoryMiB");
  const reserve = state(definition, "Reserve Slot Zero").Parameters?.Payload as Record<string, unknown>;
  assert.equal(reserve.action, "reserveOnHost");
  assert.equal(reserve["sessionId.$"], "$.request.sessionId");
  assert.equal(reserve["worldId.$"], "$.request.worldId");
  assert.equal(reserve["gameId.$"], "$.request.gameId", "placement asks by game, never by the lifecycle key (ADR-0062)");
  assert.equal(reserve["serverId.$"], undefined);
});

test("a start fills what its caller left out: the game from the server id, no world name, the configured host", async () => {
  const definition = await loadDefinition();
  const initialize = state(definition, "Initialize");
  assert.equal(initialize.Next, "Apply Request Defaults");
  assert.deepEqual(initialize.Parameters?.defaults, {
    "gameId.$": "$.serverId", worldName: "", placement: "single", launch: "disabled", appCommit: "main", policy: "cold", market: "spot", footprint: null,
    move: false, moveVolumeId: "",
  });
  const apply = state(definition, "Apply Request Defaults");
  // The request comes second, so whatever the caller sent wins.
  assert.equal(apply.Parameters?.["request.$"], "States.JsonMerge($.defaults, $.request, false)");
  assert.equal(apply.Next, "Initialize Lifecycle");
  for (const name of ["Place Fleet Session", "Place Session", "Reserve On Launched Host", "Reserve Slot Zero"]) {
    const payload = state(definition, name).Parameters?.Payload as Record<string, unknown>;
    assert.equal(payload["gameId.$"], "$.request.gameId", name);
    assert.equal(payload["policy.$"], "$.request.policy", `${name} places the session with the world's warm choice`);
    assert.equal(payload["market.$"], "$.request.market", `${name} keeps an On-Demand world off Spot`);
    assert.equal(payload["footprint.$"], "$.request.footprint", `${name} places the session with its preset's footprint`);
  }
  for (const name of ["Initialize Lifecycle", "Acquire Start Lease", "Begin Session", "Mark Session Ready", "Release Start Lease"]) {
    const payload = state(definition, name).Parameters?.Payload as Record<string, unknown>;
    assert.equal(payload["serverId.$"], "$.request.serverId", `${name} works on the record the caller named`);
  }
  const watchdog = state(definition, "Start Session Watchdog").Parameters?.Input as Record<string, unknown>;
  assert.equal(watchdog["gameId.$"], "$.request.gameId");
  assert.equal(watchdog["worldName.$"], "$.request.worldName");
});

test("the stop releases the session's reservation after the verified stop, and tolerates one that never existed", async () => {
  const url = new URL("../../workflows/stop-server-v2.asl.json.tftpl", import.meta.url);
  const template = await readFile(url, "utf8");
  const definition = withoutOperationRecord(JSON.parse(template.replaceAll(/\$\{[^}]+\}/g, "arn:aws:test:eu-central-1:123456789012:resource")) as Definition);
  assert.equal(state(definition, "Mark Session Stopped").Next, "Close Session History");
  assert.equal(state(definition, "Close Session History").Next, "Route Host Stop");
  const release = state(definition, "Release Placement");
  assert.equal(release.Next, "Route Emptied Host");
  assert.equal(release.Catch?.[0]?.Next, "Release Stop Lease");
  const payload = release.Parameters?.Payload as Record<string, unknown>;
  assert.equal(payload.action, "releasePlacement");
  assert.equal(payload["sessionId.$"], "$.request.sessionId");
  assert.equal("hostId.$" in payload, false, "the reservation is found by session, wherever the session was placed");
});

test("the placement mode routes the start: single uses the configured host, shared seeds it, and fleet excludes it", async () => {
  const definition = await loadDefinition();
  assert.equal(state(definition, "Begin Session").Next, "Route Placement Mode");
  const route = state(definition, "Route Placement Mode");
  assert.equal(route.Choices?.[0]?.Variable, "$.request.placement");
  assert.equal(route.Choices?.[0]?.StringEquals, "fleet");
  assert.equal(route.Choices?.[0]?.Next, "Place Fleet Session");
  assert.equal(route.Choices?.[1]?.StringEquals, "shared");
  assert.equal(route.Choices?.[1]?.Next, "Describe Configured Host");
  assert.equal(route.Default, "Adopt Configured Host");
  assert.deepEqual(state(definition, "Adopt Configured Host").Parameters, { "hostId.$": "$.request.instanceId", slot: "" });
  assert.equal(state(definition, "Adopt Configured Host").Next, "Start Accepted V1");

  const fleetPlacement = state(definition, "Place Fleet Session");
  assert.equal((fleetPlacement.Parameters?.Payload as Record<string, unknown>).action, "placeSession");
  assert.equal((fleetPlacement.Parameters?.Payload as Record<string, unknown>).eligibleProvenance, "launched");
  assert.equal(fleetPlacement.Next, "Route Placement");
  assert.equal(fleetPlacement.Catch?.[0]?.Next, "Placement Unavailable");

  // Shared: the configured host is always registered, so it is always a candidate.
  const chain = ["Describe Configured Host", "Describe Configured Host Shape", "Register Configured Host", "Place Session"];
  for (const [index, name] of chain.entries()) {
    const current = state(definition, name);
    assert.equal(current.Next, chain[index + 1] ?? "Route Placement");
    assert.equal(current.Catch?.[0]?.Next, "Placement Unavailable", `${name} refuses rather than starting unplaced`);
  }
  assert.equal((state(definition, "Place Session").Parameters?.Payload as Record<string, unknown>).action, "placeSession");
  assert.equal(state(definition, "Route Placement").Choices?.[0]?.Next, "Adopt Placement");
  assert.equal(state(definition, "Route Placement").Choices?.[1]?.Next, "Route Launch Market");
  assert.equal(state(definition, "Route Launch Market").Default, "Launch Host", "off, the launch is the on-demand request it always was");
  assert.match(JSON.stringify(state(definition, "Route Placement").Choices?.[1]), /\$\.request\.launch/, "launching is a setting, off by default");
  assert.equal(state(definition, "Route Placement").Default, "No Host Has Room");
  assert.deepEqual(state(definition, "Adopt Placement").Parameters, { "hostId.$": "$.placement.placement.hostId", "slot.$": "$.placement.placement.slot" });
  assert.equal(state(definition, "Adopt Placement").Next, "Route Session Volume");
  assert.equal(state(definition, "Route Session Volume").Default, "Start Accepted V1", "without a session volume the start goes on as before");
  assert.equal(state(definition, "Route Bookkeeping").Choices?.[0]?.Next, "Mark Session Ready", "a shared session already holds its reservation");
  assert.equal(state(definition, "Route Bookkeeping").Choices?.[1]?.Next, "Mark Session Ready", "a Fleet session already holds its reservation on the launched host");

  // Every host command from here on names the placed host and slot.
  const nested = state(definition, "Start Accepted V1").Parameters?.Input as Record<string, string>;
  assert.equal(nested["instanceId.$"], "$.request.placed.hostId");
  assert.equal(nested["placement.$"], "$.request.placement");
  assert.equal(nested["slot.$"], "$.request.placed.slot");
  const watchdog = state(definition, "Start Session Watchdog").Parameters?.Input as Record<string, string>;
  assert.equal(watchdog["instanceId.$"], "$.request.placed.hostId");
  assert.equal(watchdog["slot.$"], "$.request.placed.slot");
  const compensate = state(definition, "Stop Accepted V1").Parameters?.Input as Record<string, string>;
  assert.equal(compensate["instanceId.$"], "$.request.placed.hostId");
  assert.equal(compensate["slot.$"], "$.request.placed.slot");
  assert.ok(!JSON.stringify(definition.States["Describe Forced Stop Host"]).includes("$.request.instanceId"));
});

test("a session nothing has room for is cancelled cleanly, not started", async () => {
  const definition = await loadDefinition();
  for (const name of ["No Host Has Room", "Placement Unavailable"]) {
    assert.equal(state(definition, name).Next, "Begin Cancelling Unplaced Session");
  }
  assert.equal((state(definition, "Begin Cancelling Unplaced Session").Parameters?.Payload as Record<string, unknown>).action, "beginStopping");
  assert.equal(state(definition, "Begin Cancelling Unplaced Session").Next, "Mark Unplaced Session Stopped");
  assert.equal((state(definition, "Mark Unplaced Session Stopped").Parameters?.Payload as Record<string, unknown>).action, "markStopped");
  assert.equal(state(definition, "Mark Unplaced Session Stopped").Next, "Release Unplaced Lease");
  assert.equal(state(definition, "Release Unplaced Lease").Next, "Start Refused Unplaced");
  assert.equal(state(definition, "Start Refused Unplaced").Type, "Fail");
  assert.ok(!JSON.stringify(definition.States["No Host Has Room"]).includes("startExecution"), "nothing is started on a host without room");
});

test("a launch asks EC2 for the footprint's requirements, records what came back, reserves it, and lets it go if it cannot", async () => {
  const definition = await loadDefinition();
  const launch = state(definition, "Launch Host") as Record<string, any>;
  assert.equal(launch.Resource, "arn:aws:states:::aws-sdk:ec2:createFleet");
  assert.equal(launch.Parameters.Type, "instant");
  const override = launch.Parameters.LaunchTemplateConfigs[0].Overrides[0].InstanceRequirements;
  assert.equal(override.MemoryMiB["Min.$"], "$.placement.placement.requirements.memoryMiB");
  assert.equal(override.VCpuCount["Min.$"], "$.placement.placement.requirements.vcpu");
  assert.equal(override.BurstablePerformance, "excluded");
  assert.ok(!("InstanceType" in launch.Parameters.LaunchTemplateConfigs[0].Overrides[0]), "no instance type is named; EC2 answers the requirements");
  assert.equal(launch.Parameters.OnDemandOptions.AllocationStrategy, "lowest-price");
  assert.ok(JSON.stringify(launch.Parameters.TagSpecifications).includes("$.request.appCommit"), "the host is told which commit to check out");
  assert.equal(launch.Catch?.[0]?.Next, "Placement Unavailable");
  assert.equal(launch.Next, "Describe Launched Host Shape");
  assert.equal(state(definition, "Describe Launched Host Shape").Next, "Register Launched Host");
  const register = state(definition, "Register Launched Host").Parameters?.Payload as Record<string, unknown>;
  assert.equal(register.provenance, "launched");
  assert.equal(register["hostId.$"], "$.launched.instanceId");
  assert.equal(state(definition, "Register Launched Host").Next, "Reserve On Launched Host");
  assert.equal(state(definition, "Reserve On Launched Host").Next, "Adopt Placement");
  for (const name of ["Describe Launched Host Shape", "Register Launched Host", "Reserve On Launched Host"]) {
    assert.equal(state(definition, name).Catch?.[0]?.Next, "Terminate Unreserved Host", `${name}: a host nobody recorded is let go at once`);
  }
  const terminate = state(definition, "Terminate Unreserved Host") as Record<string, any>;
  assert.equal(terminate.Resource, "arn:aws:states:::aws-sdk:ec2:terminateInstances");
  assert.equal(terminate.Parameters["InstanceIds.$"], "States.Array($.launched.instanceId)");
  assert.equal(terminate.Next, "Placement Unavailable");
});
