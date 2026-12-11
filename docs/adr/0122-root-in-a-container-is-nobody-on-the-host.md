# ADR-0122 — Root in a container is nobody on the host

- Status: Accepted
- Date: 2026-12-11
- Milestone: M6
- Builds on: [ADR-0120](0120-a-game-container-keeps-only-the-powers-its-start-needs.md) (least privilege for a game
  container), [ADR-0121](0121-the-observability-tier-holds-no-socket-a-game-can-reach.md) (the observability tier)

## Context

ADR-0120 and ADR-0121 limit what a process in a container may do. Root inside a container was still uid 0 on the
host. A kernel bug or a missed setting that lets a process out of its container would land it as root on the host.

Docker's `userns-remap` maps a container's uid N to host uid OFFSET+N, where OFFSET is the start of the `dockremap`
user's range in `/etc/subuid`. Root inside is then an unprivileged uid outside. The setting is for the whole daemon,
and Docker keeps the images and volumes of a remapped daemon apart from those of a plain one.

On 2026-12-11 no persistent host existed: every host is launched from the launch template and starts from user-data.

## Decision

1. **Every new host runs Docker with `userns-remap: default`.** `server/user-data.sh` writes it to
   `/etc/docker/daemon.json` before Docker first starts. A host keeps the setting it was born with.
2. **A world's files move into the containers' range before each start.** `start.sh` reads the game service's bind
   mounts from the rendered Compose configuration and calls `hand_to_containers` (`_common.sh`) on those inside the
   checkout or the data volume. Host uid N becomes OFFSET+N, so each image's own start finds the owners it would find
   without remapping, and its own `chown` works. A file already in the range stays; a hard-linked object-cache entry
   stays. On a host without remapping the call does nothing. Host scripts still write as uid 0 or `GAME_DATA_OWNER`;
   the hand-over at the start is the one place that translates.
3. **Three tier services keep the host namespace** (`userns_mode: host`): node-exporter, cadvisor and the Docker API
   proxy. They read the host as the host sees it. They are the only ones; the tests fail on a fourth, and on any game
   service that asks for it. The proxy writes its pid file to a tmpfs, because under remapping the image's files
   belong to the shifted root.
4. **cadvisor and Prometheus start only when the proxy answers** (a health check and `service_healthy`). cadvisor
   asks Docker once, at its start; before this, a proxy that came up late left cadvisor without container names.

## Consequences

- A process that escapes a game container is an unprivileged uid on the host, with no rights on host files.
- A remapped host keeps its own image cache and volumes. A new host has none, so nothing is lost.
- The three host-namespace services stay as strong as before; ADR-0121 is what keeps a game from reaching them.
- Tested on a separate remapped Docker daemon: Minecraft and Factorio fail to start on host-owned files without the
  hand-over and start with it; the observability tier starts cold, discovers a session through the proxy and reports
  container metrics. Valheim, Palworld and Zomboid are not tested under remapping; their first start on a new host is
  the check.
