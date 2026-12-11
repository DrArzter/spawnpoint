# ADR-0120 — A game container keeps only the powers its start needs

- Status: Accepted
- Date: 2026-12-11
- Milestone: M6
- Relates: [ADR-0033](0033-connectivity-as-a-strategy.md) (exploitation of a server is the real risk)

## Context

A game server runs code that the host does not control: the game itself, its mods and plugins, and what players send
to it. ADR-0033 names automated exploitation of a server as the real risk. A process that takes over a game container
should stay in it.

Every game service ran with Docker's default capabilities, could gain privilege from a setuid file in its image, and
had no bound on its process count. Every game image starts as root for one reason: it changes the owner of its data
folders and then switches to its own user (`gosu`, `setpriv`, `su` or `supervisord`).

## Decision

Every service that a game's own compose files define:

1. drops every capability (`cap_drop: [ALL]`) and adds back at most `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETUID`,
   `SETGID` and `KILL`: what a root start needs to own its folders, switch to its user and signal it;
2. sets `no-new-privileges:true`, so no setuid or file capability raises a process above what it started with;
3. sets a `pids_limit` (4096 for a game server, whose threads count towards it; less for a helper).

A helper that needs none of these, such as the Minecraft exporter, adds no capability back.

`server/tests/compose-bindings-test.sh` renders each game's own files and fails on a service that misses one of the
three, adds another capability, or is privileged. A new game passes only with the same settings.

## Consequences

- Dropped from the default set: `NET_RAW` (forged packets on the bridge), `MKNOD`, `SETFCAP`, `SETPCAP`, `SYS_CHROOT`,
  `AUDIT_WRITE`, `FSETID` and `NET_BIND_SERVICE`. A game that needs one of them names it in its compose file and in
  this ADR's list, and the test changes with it.
- Root inside the container is still root on the host's user ids. User namespace remapping would close that. It
  changes the owner of every world's files, so it is a separate decision.
- The shared observability tier is not a game's and is outside this decision. Its `cadvisor` is privileged and a host
  service mounts the Docker socket; both stay a known gap.
