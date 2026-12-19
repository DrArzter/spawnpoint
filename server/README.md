# server

What runs on a host: the Compose files of the game container, the game modules, and the scripts that the workflows
run there through SSM. No person runs these scripts in production.

## What is here

| Path | Holds |
| --- | --- |
| `compose.yaml`, `compose.release.yaml` | The Minecraft container, with an exact image tag and never `latest` ([ADR-0005](../docs/adr/0005-containerised-game-server.md)). Every other game has its Compose file in its module |
| [`games/`](games/README.md) | One module per game: `game.json`, `game.sh` and a Compose file ([ADR-0034](../docs/adr/0034-per-game-adapter.md)). `_dispatch.sh` picks the module of the world's game; a world that names no game is Minecraft |
| `scripts/` | The host steps: start and stop a session, save, archive, upload and verify a backup, download and reconcile a release, probe players. Each script says what it does in its header comment |
| `connectivity/` | One script per way to publish an address: `raw.sh`, `route53.sh`, `zerotier.sh` ([ADR-0033](../docs/adr/0033-connectivity-as-a-strategy.md)) |
| `observability/` | Prometheus and Grafana configuration and dashboards |
| [`releases/`](releases/README.md) | The release manifest contract |
| [`worlds/`](worlds/README.md) | The host's fallback world catalog and the layout of a world's directories |
| `tests/` | Shell tests of the scripts, with fake `aws` and `curl` |

## Host kinds

- **A launched host** is created for a session from the `spawnpoint-fleet-host` launch template
  ([ADR-0054](../docs/adr/0054-place-a-session-on-a-host-with-room.md)). `user-data-fleet.sh.tftpl` runs the base
  setup of `user-data.sh` (Docker, a pinned Compose plugin, SSM), checks this repository out at the commit its
  `AppCommit` tag names, and renders `.env` from Parameter Store with `scripts/render-host-env.sh`. It has no data
  volume. A start restores the world from S3, or mounts the session's volume where that is switched on.
- **The persistent host** has a data volume that holds the worlds, the mod directories and the release cache
  ([ADR-0010](../docs/adr/0010-world-persistence-and-backups.md)).

On either host, nothing that matters is inside the image.

## Script rules

- **Safe to run twice.** The automation retries.
- **`key=value` lines on standard output**, diagnostics on standard error, and a non-zero exit when the requested
  state was not reached. Step Functions reads the exit code and the keys; it does not repeat host logic. The format
  rule is in [AGENTS.md](../AGENTS.md#data-formats-and-names).
- **An unknown reading is never an empty reading.** `check-session-activity.sh` answers `activity=idle` or `active`
  with exit 0 only when the game returned a valid player count. A stopped container, a failed probe or an answer it
  cannot parse is `activity=unknown` with exit 2, and the watchdog does not count it. The script never prints player
  names.
- **A restore never writes into a live directory.** `restore-world.sh` refuses the live data path and any target that
  is not empty. `verify-archive.sh` needs the `.sha256` file beside the archive.
- **The host cannot delete a backup.** Its role has no `s3:DeleteObject`. The `spawnpoint-backup-retention` Lambda
  prunes backups.
- **A backup's key includes its SHA-256**, so a retried upload verifies the object that exists and writes no copy.

## Observability

A host runs one observability tier for all its sessions: the Compose project `spawnpoint-observability`
(`observability/compose.host.yaml` over `observability/compose.yaml`). `scripts/ensure-host-observability.sh` brings
it up before the host's first placed session, and it stays while the host runs. Prometheus finds each session's
exporter by label, through a proxy that answers only the container and network lists
([ADR-0121](../docs/adr/0121-the-observability-tier-holds-no-socket-a-game-can-reach.md),
[ADR-0123](../docs/adr/0123-prometheus-reads-only-the-container-list.md)).

Prometheus listens on loopback only. Grafana listens on loopback unless `GRAFANA_BIND_ADDRESS` says otherwise.
**Never open port 3000 in a security group.**

## Spot interruption

A launched Spot host runs `scripts/spot-watcher.sh` as the `spawnpoint-spot-watcher` service;
`user-data-fleet.sh.tftpl` installs it only when the instance's market is Spot
([ADR-0102](../docs/adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md)). Each session on a session volume
leaves a record (`_session-records.sh`). On a rebalance recommendation the watcher saves every recorded session. On
the two-minute notice `save-for-interruption.sh` announces a countdown where the game can, saves to the session
volume, flushes it and puts one `spawnpoint.host` event on the default bus. Nothing goes to S3 on this path.

## Run a server on your machine

Copy `.env.example` to `.env` and fill it in. The scripts find the Compose project relative to their own location.

```bash
server/scripts/start.sh
server/scripts/status.sh
server/scripts/stop.sh
```

`SERVER_PROJECT_DIRECTORY` and `SERVER_COMPOSE_FILE` point the scripts at another Compose project. Set
`SERVER_DATA_DIR`, `SERVER_MODS_DIR` and `SERVER_BACKUP_DIR` to test archive and restore on fixture directories.

## Tests

`scripts/check.sh server` runs the suite. `compose-bindings-test.sh` renders configuration with the real
`docker compose`, so it runs on the machine. The other tests need a GNU userland and run in a container.
