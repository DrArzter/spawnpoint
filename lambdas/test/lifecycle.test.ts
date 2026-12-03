import assert from "node:assert/strict";
import test from "node:test";

import {
  LifecycleConflict,
  acquireLease,
  beginSession,
  beginStopping,
  cancelStopping,
  initialLifecycleRecord,
  isIdleStopEligible,
  markSessionReady,
  markStopped,
  recordPlayerObservation,
  recordStopFailure,
  registerWatchdog,
  releaseLease,
  renewLease,
  stopFailureReason,
} from "../src/domain/lifecycle.ts";

const NOW = 1_786_665_600;

function readySession() {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 300);
  const starting = beginSession(acquired.record, acquired.ownership, "session-1", "world-1", NOW + 1);
  const ready = markSessionReady(starting, acquired.ownership, "session-1", NOW + 2);
  return { record: ready, ownership: acquired.ownership };
}

test("lease acquisition is idempotent for its owner and excludes a concurrent operation", () => {
  const initial = initialLifecycleRecord("minecraft", NOW);
  const first = acquireLease(initial, "start-op", NOW, 300);
  const retry = acquireLease(first.record, "start-op", NOW + 1, 300);

  assert.equal(retry.record, first.record);
  assert.deepEqual(retry.ownership, first.ownership);
  assert.throws(
    () => acquireLease(first.record, "stop-op", NOW + 1, 300),
    LifecycleConflict,
  );
});

test("an expired lease can be taken over only with a higher fencing token", () => {
  const first = acquireLease(initialLifecycleRecord("minecraft", NOW), "dead-op", NOW, 10);
  const replacement = acquireLease(first.record, "recovery-op", NOW + 10, 300);

  assert.equal(first.ownership.fencingToken, 1);
  assert.equal(replacement.ownership.fencingToken, 2);
  assert.throws(
    () => beginSession(replacement.record, first.ownership, "stale-session", "world-old", NOW + 11),
    LifecycleConflict,
  );
});

test("an expired owner cannot renew or release itself back into authority", () => {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 10);

  assert.throws(
    () => renewLease(acquired.record, acquired.ownership, NOW + 10, 300),
    LifecycleConflict,
  );
  assert.throws(
    () => releaseLease(acquired.record, acquired.ownership, NOW + 10),
    LifecycleConflict,
  );
});

test("session transitions require the current lease and exact session id", () => {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 300);
  const starting = beginSession(acquired.record, acquired.ownership, "session-1", "world-1", NOW + 1);

  assert.equal(starting.desiredState, "running");
  assert.equal(starting.observedState, "starting");
  assert.equal(starting.activeWorldId, "world-1");
  assert.throws(
    () => markSessionReady(starting, acquired.ownership, "session-old", NOW + 2),
    LifecycleConflict,
  );
  assert.equal(
    markSessionReady(starting, acquired.ownership, "session-1", NOW + 2).observedState,
    "ready",
  );
});

test("only one watchdog can own a session and its retries are idempotent", () => {
  const { record, ownership } = readySession();
  const watched = registerWatchdog(record, ownership, "session-1", "watchdog-1", NOW + 3);

  assert.equal(
    registerWatchdog(watched, ownership, "session-1", "watchdog-1", NOW + 4),
    watched,
  );
  assert.throws(
    () => registerWatchdog(watched, ownership, "session-1", "watchdog-2", NOW + 4),
    LifecycleConflict,
  );
});

test("only the current watchdog can hand its session to a relay", () => {
  const { record, ownership } = readySession();
  let watched = registerWatchdog(record, ownership, "session-1", "watchdog-1", NOW + 3);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "observation-1", 0, NOW + 4);

  assert.throws(
    () => registerWatchdog(watched, ownership, "session-1", "relay-1", NOW + 5, "watchdog-other"),
    LifecycleConflict,
  );
  const relayed = registerWatchdog(watched, ownership, "session-1", "relay-1", NOW + 5, "watchdog-1");
  assert.equal(relayed.idle?.watchdogExecutionId, "relay-1");
  assert.equal(relayed.idle?.consecutiveEmpty, 0);
  assert.equal(relayed.idle?.playersOnline, 0, "the last reading stays visible across the hand-over");
  assert.equal(
    registerWatchdog(relayed, ownership, "session-1", "relay-1", NOW + 6, "watchdog-1"),
    relayed,
    "a retried relay registration is idempotent",
  );
  assert.throws(
    () => recordPlayerObservation(relayed, "session-1", "watchdog-1", "observation-2", 0, NOW + 6),
    LifecycleConflict,
    "the predecessor no longer owns the session",
  );
});

test("only consecutive successful empty readings make idle stop eligible", () => {
  const { record, ownership } = readySession();
  let watched = registerWatchdog(record, ownership, "session-1", "watchdog-1", NOW + 3);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-1", 0, NOW + 4);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-2", 0, NOW + 5);
  assert.equal(isIdleStopEligible(watched, "session-1", "watchdog-1", 3), false);

  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-failed", null, NOW + 6);
  assert.equal(watched.idle?.consecutiveEmpty, 0);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-3", 0, NOW + 7);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-4", 0, NOW + 8);
  watched = recordPlayerObservation(watched, "session-1", "watchdog-1", "read-5", 0, NOW + 9);
  assert.equal(isIdleStopEligible(watched, "session-1", "watchdog-1", 3), true);

  const duplicate = recordPlayerObservation(
    watched,
    "session-1",
    "watchdog-1",
    "read-5",
    0,
    NOW + 10,
  );
  assert.equal(duplicate, watched);
  assert.equal(duplicate.idle?.consecutiveEmpty, 3);

  const active = recordPlayerObservation(
    watched,
    "session-1",
    "watchdog-1",
    "read-6",
    1,
    NOW + 11,
  );
  assert.equal(active.idle?.consecutiveEmpty, 0);
});

test("a stale watchdog cannot observe or stop a newer session", () => {
  const first = readySession();
  let record = registerWatchdog(
    first.record,
    first.ownership,
    "session-1",
    "watchdog-1",
    NOW + 3,
  );
  record = beginStopping(record, first.ownership, "session-1", NOW + 4);
  record = markStopped(record, first.ownership, "session-1", NOW + 5);
  record = releaseLease(record, first.ownership, NOW + 6);

  const second = acquireLease(record, "start-op-2", NOW + 7, 300);
  record = beginSession(second.record, second.ownership, "session-2", "world-2", NOW + 8);
  record = markSessionReady(record, second.ownership, "session-2", NOW + 9);
  record = registerWatchdog(record, second.ownership, "session-2", "watchdog-2", NOW + 10);

  assert.throws(
    () => recordPlayerObservation(record, "session-1", "watchdog-1", "late-read", 0, NOW + 11),
    LifecycleConflict,
  );
  assert.equal(isIdleStopEligible(record, "session-1", "watchdog-1", 1), false);
});

test("stop holds the lease until the exact session is durably stopped", () => {
  const ready = readySession();
  const stopping = beginStopping(ready.record, ready.ownership, "session-1", NOW + 3);

  assert.equal(stopping.desiredState, "stopped");
  assert.equal(stopping.observedState, "stopping");
  assert.throws(
    () => acquireLease(stopping, "start-op-2", NOW + 4, 300),
    LifecycleConflict,
  );

  const stopped = markStopped(stopping, ready.ownership, "session-1", NOW + 5);
  assert.equal(stopped.observedState, "stopped");
  assert.equal(stopped.activeSessionId, null);
  assert.equal(stopped.activeWorldId, null);
  assert.equal(stopped.idle, null);
});

test("a player-race refusal returns the exact stopping session to ready", () => {
  let ready = readySession();
  let record = registerWatchdog(
    ready.record,
    ready.ownership,
    "session-1",
    "watchdog-1",
    NOW + 3,
  );
  record = recordPlayerObservation(record, "session-1", "watchdog-1", "empty-1", 0, NOW + 4);
  record = beginStopping(record, ready.ownership, "session-1", NOW + 5);
  record = cancelStopping(record, ready.ownership, "session-1", NOW + 6);

  assert.equal(record.desiredState, "running");
  assert.equal(record.observedState, "ready");
  assert.equal(record.activeSessionId, "session-1");
  assert.equal(record.idle?.consecutiveEmpty, 0);
  assert.equal(cancelStopping(record, ready.ownership, "session-1", NOW + 7), record);
});

test("the session's address is the host's answer, kept while the session is ready and cleared when it stops", () => {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 300);
  const starting = beginSession(acquired.record, acquired.ownership, "session-1", "world-1", NOW + 1);
  assert.equal(starting.activeSessionAddress, null);
  const ready = markSessionReady(starting, acquired.ownership, "session-1", NOW + 2, "172.29.23.24:30010");
  assert.equal(ready.activeSessionAddress, "172.29.23.24:30010");
  assert.equal(markSessionReady(ready, acquired.ownership, "session-1", NOW + 3), ready, "a repeated mark without an address changes nothing");
  assert.equal(markSessionReady(ready, acquired.ownership, "session-1", NOW + 3, "172.29.23.24:30010"), ready);
  const stopping = beginStopping(ready, acquired.ownership, "session-1", NOW + 4);
  const stopped = markStopped(stopping, acquired.ownership, "session-1", NOW + 5);
  assert.equal(stopped.activeSessionAddress, null);
  assert.throws(() => markSessionReady(starting, acquired.ownership, "session-1", NOW + 2, "  "), /connectionAddress/);
});

test("uptime starts when the session becomes ready, survives a refused stop and ends when it stops", () => {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 300);
  const starting = beginSession(acquired.record, acquired.ownership, "session-1", "world-1", NOW + 1);
  assert.equal(starting.readyAtEpochSeconds, null);
  const ready = markSessionReady(starting, acquired.ownership, "session-1", NOW + 2);
  assert.equal(ready.readyAtEpochSeconds, NOW + 2);
  assert.equal(markSessionReady(ready, acquired.ownership, "session-1", NOW + 9, "172.29.23.24:30010").readyAtEpochSeconds, NOW + 2, "a repeated mark keeps the first time");
  const stopping = beginStopping(ready, acquired.ownership, "session-1", NOW + 4);
  assert.equal(cancelStopping(stopping, acquired.ownership, "session-1", NOW + 5).readyAtEpochSeconds, NOW + 2);
  assert.equal(markStopped(stopping, acquired.ownership, "session-1", NOW + 6).readyAtEpochSeconds, null);
});

test("a ready record written before the field existed stays without a ready time", () => {
  const acquired = acquireLease(initialLifecycleRecord("minecraft", NOW), "start-op", NOW, 300);
  const starting = beginSession(acquired.record, acquired.ownership, "session-1", "world-1", NOW + 1);
  const { readyAtEpochSeconds: _unused, ...legacy } = markSessionReady(starting, acquired.ownership, "session-1", NOW + 2);
  assert.equal(markSessionReady(legacy, acquired.ownership, "session-1", NOW + 3), legacy);
});

// ADR-0111: a failed stop leaves the session stopping and says the stop is over.
function failedStop() {
  const ready = readySession();
  const released = releaseLease(ready.record, ready.ownership, NOW + 3);
  const stop = acquireLease(released, "stop-op", NOW + 4, 300);
  const stopping = beginStopping(stop.record, stop.ownership, "session-1", NOW + 5);
  const failed = recordStopFailure(stopping, stop.ownership, "session-1", "save_failed", NOW + 6);
  return { stopping, failed, ownership: stop.ownership };
}

test("a failed stop is recorded on the stopping session it held, and the session stays stopping", () => {
  const { stopping, failed, ownership } = failedStop();
  assert.equal(failed.observedState, "stopping");
  assert.equal(failed.desiredState, "stopped");
  assert.equal(failed.activeSessionId, "session-1");
  assert.deepEqual(failed.stopFailure, { operationId: "stop-op", reason: "save_failed", atEpochSeconds: NOW + 6 });
  assert.deepEqual(failed.lease, stopping.lease, "the lease is left to expire, as before");
  assert.equal(recordStopFailure(failed, ownership, "session-1", "save_failed", NOW + 7), failed, "a repeated write changes nothing");
});

test("a failed stop is recorded even after its lease expired, but never over a later operation's lease", () => {
  const { stopping, ownership } = failedStop();
  const late = recordStopFailure(stopping, ownership, "session-1", "save_timed_out", NOW + 10_000);
  assert.equal(late.stopFailure?.reason, "save_timed_out");

  const retry = acquireLease(stopping, "stop-op-2", NOW + 10_000, 300);
  assert.throws(() => recordStopFailure(retry.record, ownership, "session-1", "save_failed", NOW + 10_001), LifecycleConflict);
  assert.throws(() => recordStopFailure(stopping, ownership, "session-2", "save_failed", NOW + 7), LifecycleConflict);
  const ready = readySession();
  assert.throws(() => recordStopFailure(ready.record, ready.ownership, "session-1", "save_failed", NOW + 3), LifecycleConflict, "only a stopping session");
});

test("the next stop, its cancel or its stopped mark ends a recorded failure", () => {
  const { failed } = failedStop();
  const retry = acquireLease(failed, "stop-op-2", NOW + 400, 300);
  const again = beginStopping(retry.record, retry.ownership, "session-1", NOW + 401);
  assert.equal("stopFailure" in again, false);
  assert.equal(again.observedState, "stopping");
  assert.equal(beginStopping(again, retry.ownership, "session-1", NOW + 402), again, "a repeated begin without a failure changes nothing");

  assert.equal("stopFailure" in markStopped(retry.record, retry.ownership, "session-1", NOW + 401), false);
  assert.equal("stopFailure" in cancelStopping(retry.record, retry.ownership, "session-1", NOW + 401), false);
});

test("a failed stop's reason comes from the error its workflow caught, the nested run's inside the cause", () => {
  assert.equal(stopFailureReason({ Error: "Spawnpoint.V2PlacementLookupFailed" }), "placement_unreadable");
  const nested = (error: string) => ({ Error: "States.TaskFailed", Cause: JSON.stringify({ status: "FAILED", error, cause: "..." }) });
  assert.equal(stopFailureReason(nested("Spawnpoint.SsmTimedOut")), "host_unreachable");
  assert.equal(stopFailureReason(nested("Spawnpoint.SessionStopFailed")), "save_failed");
  assert.equal(stopFailureReason(nested("Spawnpoint.SessionStopTimedOut")), "save_timed_out");
  assert.equal(stopFailureReason(nested("Spawnpoint.WorldNotOnHost")), "world_not_on_host");
  assert.equal(stopFailureReason(nested("Spawnpoint.HostActivityUnknown")), "host_activity_unknown");
  assert.equal(stopFailureReason(nested("Spawnpoint.InstanceCannotStop")), "host_not_stoppable");
  assert.equal(stopFailureReason(nested("Spawnpoint.InstanceStopTimedOut")), "host_stop_timed_out");
  assert.equal(stopFailureReason({ Error: "States.Runtime", Cause: "something else" }), "unknown");
  assert.equal(stopFailureReason(null), "unknown");
  assert.equal(stopFailureReason("Spawnpoint.SsmTimedOut"), "unknown", "only an object with Error and Cause is read");
});
