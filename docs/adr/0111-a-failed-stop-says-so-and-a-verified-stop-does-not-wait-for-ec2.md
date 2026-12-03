# ADR-0111 — A failed stop says so, and a verified stop does not wait for EC2

- Status: Accepted, implemented
- Date: 2026-12-03
- Milestone: M6
- Builds on: [ADR-0073](0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md) (a stop
  succeeds only on a verified archive), [ADR-0105](0105-every-operation-writes-its-own-record.md) (every operation
  writes its own record), [ADR-0104](0104-the-tables-send-the-panels-reload-message.md) (the tables send the reload
  message), [ADR-0102](0102-spot-for-cold-launched-hosts-with-a-session-volume.md) (Spot and the session volume)

## Context

PR #331 left two causes of "the panel shows stopping too long".

**B5b. A failed stop looked like progress.** When Stop server V2 fails after `Begin Stopping Session`, at
`Verified Stop Failed` or `Placement Lookup Failed`, the session record stays `stopping`. That is on purpose (ADR-0073):
the session stays fenced, and a later stop retries it. Since ADR-0105 the run's own operation record already ends as
`failed` with its error. But the panel reads the session record, not the ended operation record, and nothing in the
snapshot links a world to its last ended run. So the world showed `Stopping` for as long as nobody stopped it again.

**B9c. The session was marked stopped only after EC2 stopped.** The V1 host stop saved the world, verified the
archive, then stopped an on-demand host and polled it, up to `maxInstancePolls × instancePollSeconds` (30 × 10 s). Stop
server V2 waited for all of it before `Mark Session Stopped`. The world was saved minutes before the panel said so.

## Decision

**The session record keeps the failed stop.** The record gains an optional `stopFailure`
(`operationId`, `reason`, `atEpochSeconds`). It does not change what `stopping` means: the state stays `stopping`, so
the fence, the lease and every guard on `stopping` are as before. It only says that the stop is over and why.

- The coordinator's `recordStopFailure` writes it. It requires the same session, a `stopping` record and the stop's
  fencing token: no operation may have taken a lease since. It does not require an unexpired lease, because a long
  host stop can outlive its lease. The next `beginStopping`, `cancelStopping` or `markStopped` removes it.
- Stop server V2 calls it on its two failure paths that leave a session `stopping`: `Record Verified Stop Failure`
  (with what `Stop Accepted V1` caught) and `Record Placement Lookup Failure`. Both are best effort; a refused write
  ends the stop the same way as before.
- The reason is read from the caught error and cause, where the nested run's own error is: `host_unreachable`,
  `save_failed`, `save_timed_out`, `world_not_on_host`, `host_activity_unknown`, `host_not_stoppable`,
  `host_stop_timed_out`, `placement_unreadable`, else `unknown`.
- The field sits inside the record's existing `lifecycle` map, whose fields are camelCase. It follows that map, not
  the snake_case rule for new attributes, as `readyAtEpochSeconds` did.
- The snapshot's `WorldSession` gains `stopFailure: { reason, atEpochSeconds } | null`, only while the session is
  `stopping`. The operation id stays in the record. A change of `stopFailure` sends the panel's reload message.

**The panel shows a failed stop as failed.** While no operation holds the world, a `stopping` session with a
`stopFailure` shows the `Status` `Stop failed` (kind `error`) on the world page, its row and its session detail, and
one error `Notice` with the reason. Stop is offered again, on a fleet world and on a configured one. The settle poll
treats it as settled.

**Stop server V2 marks the session stopped before the EC2 stop.** It sends `instance: "leave"` to the V1 host stop,
which then ends after the verified archive with `session_stopped_host_left` and does not touch EC2. Any other caller,
and an older V1, stop the host as before. V2 then runs, in order:

1. `Mark Session Stopped` and `Close Session History`, as before;
2. `Route Host Stop`: for `session_stopped_host_left` only, read the host's market; leave a Spot host running for the
   drain; stop any other host and wait until it is `stopped`, within the same poll limits;
3. the session volume release, the placement release, the drain and the lease release, as before.

The host stop runs while V2 still holds the stop lease and the placement, so no start or drain meets a host on its
way down. It writes the status V1 would have written (`stopped` or `session_stopped_spot_host`), so the volume route
reads one status. A host stop that fails or is not confirmed is recorded as a caught error, and the stop goes on.
The V2 stop role may now stop the configured host and launched hosts, and describe instances.

## Consequences

- A failed stop shows `Stop failed` and its reason at once, and its world offers Stop again.
- The panel shows a verified stop as stopped when the archive is verified, not up to five minutes later. The run
  itself still ends after the host is stopped and released.
- A host that does not stop in time no longer fails the stop, and no longer leaves the session `stopping`. It also no
  longer fails the V1 host stop, so the `spawnpoint-stop-server-failed` alarm does not see it. The operation record
  keeps it as a caught error; the running-hours alarm (configured host) and the drain (launched host) are the backstop.
- `HostActivityUnknown` still fails the stop, although the world is saved. The panel says so in its reason.
- A failure that happens before `Begin Stopping Session`, or a refused `recordStopFailure`, leaves the session
  `stopping` without a reason, as before. The panel then shows `Stopping`, and the existing Stop-again hint of a fleet
  world still applies.
- The game-level status (the game picker and the session overview) still counts such a world as stopping.

## Alternatives considered

| Option | Why not chosen |
| --- | --- |
| Read the world's last ended operation record in the read model | The records have no index by world; the read model would need one, a query per world and a rule for which run counts |
| A new observed state `stop_failed` | Every guard that fences a `stopping` session would need it too; a retry and the recovery path would change |
| Mark the session stopped and stop EC2 after the lease is released | A start could reserve the host while it is stopping, and the configured host could be stopped under a new session |
| Keep the EC2 stop in V1 and signal V2 with a task token | V2 would still have to wait for V1 to finish before it releases the lease; two waits instead of one |
