# ADR-0126 — Operate a host from the panel through fixed actions

- Status: Accepted
- Date: 2026-12-18
- Milestone: M6
- Builds on: [ADR-0007](0007-ssm-instead-of-ssh.md) (SSM, not SSH),
  [ADR-0054](0054-place-a-session-on-a-host-with-room.md) (host records and placement),
  [ADR-0063](0063-run-console-commands-through-one-ssm-document.md) (one document, one script, recorded per identity),
  [ADR-0094](0094-read-a-world-log-and-ask-a-model-about-it.md) (send now, collect the answer later),
  [ADR-0125](0125-mcp-offers-every-tool-a-person-may-call-by-its-consequence.md) (a tool's consequence decides MCP)

## Context

The panel lets a person do much with a world: start, stop, console, settings, files, whitelist, backups, logs. It lets
them do little with a host: see it in the list, read its CPU and memory, and delete a persistent host once it is empty
(`host.manage`). Everything else needs the AWS console or a Session Manager shell: to see what runs on a host, why its
disk is full, to restart one game that hangs while the others play, or to collect logs for a fault.

The owner wants an owner or an operator to do more from the panel. The limits do not change: no SSH and no inbound
port (ADR-0007), no shell behind the panel's sign-in, every action recorded against the person who ran it, and least
privilege for the API role.

## Decision

### Three permissions in the group Hosts

| Permission | Label | Gives |
| --- | --- | --- |
| `host.read` (new) | See hosts | The host page, the host's report, the action history |
| `host.operate` (new) | Operate hosts | The actions below |
| `host.manage` | Delete hosts | Unchanged |

Only the Owner role holds them by default. Roles are the owner's data: the owner may give them to an operator role or
to one person.

### A host page

`/hosts/{hostId}` in the console, reached from the host list. It shows what the panel already knows and what the host
reports:

- **From the records:** state, shape, market (Spot or On-Demand), provenance, launch time, and each reservation: the
  world, its slot and its session.
- **From the metrics:** CPU, memory and network, as `GET /hosts/{hostId}/metrics` reads them today.
- **From the host report (new):** use and size of each filesystem, the game containers with their state, image and
  uptime, the object cache's size, the host's uptime and its image id.
- **History:** the last thirty actions on the host, with who ran them, when, and the outcome.

### Fixed actions through one document

One SSM document, `spawnpoint-host`, runs one script, `server/scripts/host-action.sh`, and nothing else, as the console
does (ADR-0063). Its parameters admit no free text:

- `action`: one of `report`, `restart-game`, `free-disk`, `diagnostics`;
- `world_id` and `slot`: patterns with no quote, space or shell metacharacter; only `restart-game` uses them;
- `diagnostics_key`: an object key the API makes, under `diagnostics/<hostId>/`.

The API role may send that document only to the hosts it may send the console document to. A call is sent and recorded
at once and answered `202`; the page collects the result when it next reads the history (ADR-0094).

| Action | What it does | What it never does | Consequence (ADR-0125) |
| --- | --- | --- | --- |
| `report` | Writes the host report as `key=value` lines | Changes nothing | Read |
| `restart-game` | Asks the world's game to save, then restarts its container on the same slot (`compose restart`), whose stop gives the game its own grace period, up to 180 seconds. A game that hangs and does not answer the save is restarted all the same. The session and its address stay | Touches another slot, the world's data or its release | Reversible write |
| `free-disk` | Removes container images that no container uses, a stopped one included, and none pulled in the last day; then runs `evict-object-cache.sh` with every release on the host as `--keep` | Touches a world's data, a backup or a payload in use | Reversible write |
| `diagnostics` | Collects the host's service journal, container states and the last lines of each container log, filesystem use and memory into one archive, uploads it to the backup bucket under `diagnostics/<hostId>/`, and the panel offers a download link for fifteen minutes. The objects expire after seven days | Copies a secret: the host's runtime env is read only to redact its secret values from the logs, as the world log does (ADR-0094) | Read, off MCP: the logs name players and their addresses |

### Close a host to new worlds

A host record gets `closedSinceEpochSeconds`, beside `drainingSinceEpochSeconds` in the same stored map. While it is set, placement's `accepts` refuses the host for any new
session; the worlds on it keep running and stop as usual. **Close** and **Open** are one API call, with `closed` true or false, that writes
the record with its version check. A closed host also counts as no room for the fleet's headroom. They send nothing to the host. This is not the lifecycle's `draining`, which placement may still
reuse. Both are reversible writes.

### Guards

- An action on a host with a running operation (start, stop, promote, host) is refused with `409`, so that it never
  races the lifecycle.
- `restart-game` is refused for a slot without a ready session.
- Every action is recorded like a console command: the identity and its display name, the MCP client when there is one,
  the host, the action and its parameters, the status, and up to 4,000 characters of the result. Records expire after
  ninety days.
- A host the API does not know (no record, or a provider reference that does not match) gets `404`.

### Not in this decision

- **Reboot, stop or start a host, and capacity controls** (instance type, pinning a world, host limits). They stop
  every world on the host or change what the account pays, and need their own decision.
- **A shell in the panel.** It would make the panel's sign-in the only guard in front of root on every host. A holder of
  `host.manage` gets a link that opens Session Manager for the instance in the AWS console, where AWS checks their own
  access.
- **OS patching and image refresh.** Hosts are replaced, not patched in place ([ADR-0048](0048-one-instance-per-active-world.md)).

## Consequences

- An owner sees a host's contents and fixes the usual faults (a hung game, a full disk, a fault to send to someone)
  without the AWS console.
- The API role gains `ssm:SendCommand` on one more document, limited to the same hosts as the console.
- New code: `host-action.sh` with a test per action, the document in `infra/terraform-access-api`, the routes and their
  tools, the `closed` check in `accepts` with its test, and the host page with its contract test and UI audit state.
- Settled while building: a stopped session keeps its container (`compose stop`), so `free-disk` keeps a kept world's
  image without a list; the slowest graceful stop is 180 seconds (Minecraft and Project Zomboid), so the document's
  step may run ten minutes.
