# ADR-0121 — The observability tier holds no socket a game can reach

- Status: Accepted
- Date: 2026-12-11
- Milestone: M6
- Builds on: [ADR-0120](0120-a-game-container-keeps-only-the-powers-its-start-needs.md) (least privilege for a game
  container), [ADR-0054](0054-place-a-session-on-a-host-with-room.md) (the host tier, phase 9)

## Context

Every host runs the observability tier: in an unplaced session it is part of the session's own Compose project, and
on a placed host it is one project per host. ADR-0120 left it out.

- `cadvisor` ran `privileged`, with the host's `/var/run` mounted. That folder holds the Docker and containerd
  sockets.
- On a placed host, Prometheus ran as root with the Docker socket mounted, to discover each session's exporter.
- A socket mounted read-only does not limit its API. A process that can write to the Docker socket can start a
  privileged container, which is root on the host. The containerd socket gives the same.
- In an unplaced session every service shared the project's default network, so the game server could reach
  cadvisor, node-exporter, Prometheus and Grafana.

## Decision

1. **One service holds the Docker socket: `docker-api`**, a filtering proxy
   (`tecnativa/docker-socket-proxy`, pinned). It answers reads of containers, networks, info and version and
   refuses every other request, every write and every exec. It sits on `docker-api`, an internal network with no
   route out. Only cadvisor and the host's Prometheus join it.
2. **Prometheus discovers sessions through the proxy** (`docker_sd_configs` host `tcp://docker-api:2375`). It runs
   as its image's own user and mounts no socket.
3. **cadvisor is not privileged.** It drops every capability except `DAC_READ_SEARCH`, which it needs to read
   Docker's folders, and asks the proxy for container names and labels. cadvisor 0.60 reads Docker's containers
   through containerd, so it keeps the containerd socket, read-only. That socket is as strong as Docker's, so point 4
   is what protects it.
4. **The tier has its own network, `metrics`.** No tier service joins a session's default network. A game's exporter
   joins `metrics` to be scraped. The game server reaches no tier service.
5. Every tier service sets `no-new-privileges`, drops every capability (cadvisor adds back one) and has a process
   bound, as ADR-0120 asks of a game.

`server/tests/compose-bindings-test.sh` renders the tier as a session runs it and as a host runs it. It fails when a
service is privileged, when any service other than `docker-api` mounts the Docker socket, when `docker-api` is not
internal, when a tier service misses one of the settings in point 5, or when a tier service joins the default
network.

## Consequences

- [ADR-0123](0123-prometheus-reads-only-the-container-list.md) narrows Prometheus to the container list. Before
  it: a compromised Prometheus or Grafana can read container metadata through the proxy (including a container's logs
  and files through `GET`), but cannot create, start or exec. It is no longer root on the host.
- cadvisor still holds a socket that is root-equivalent. Nothing in a game can reach cadvisor; an attacker must first
  take a service on `metrics` or `docker-api`.
- The same change fixes `observability/scrape/minecraft.yml`. Prometheus 3 refuses an included file without its
  `scrape_configs:` key, so Prometheus exited at the start of every unplaced Minecraft session.
- `/dev/kmsg` is gone, so cadvisor reports no OOM events. The dashboards do not use them.
