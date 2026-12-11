# ADR-0123 — Prometheus reads only the container list

- Status: Accepted
- Date: 2026-12-11
- Milestone: M6
- Builds on: [ADR-0121](0121-the-observability-tier-holds-no-socket-a-game-can-reach.md) (the Docker API proxy)

## Context

ADR-0121 gave the tier one Docker API proxy, shared by cadvisor and the host's Prometheus. It answers every `GET`
under `/containers`, `/networks`, `/info` and `/version`. That includes a container's details, whose environment
carries the RCON and admin passwords and the CurseForge key, and its files and logs.

cadvisor needs the details. Prometheus discovers sessions with two calls only, measured on 2026-12-11:
`GET /containers/json` and `GET /networks`. Prometheus also takes in data from every session's exporter, so it is the
more exposed of the two.

## Decision

On a host, Prometheus has its own proxy, `docker-list` (the same pinned image). Its haproxy template
(`observability/docker-list.haproxy.cfg.template`) replaces every allow rule of the image's own with one: `GET` of
`/containers/json`, `/networks`, `/version` and `/_ping`, with or without an API version prefix, and the full path
only. Everything else is refused. It sits on `docker-list`, an internal network that only Prometheus joins.
Prometheus leaves the `docker-api` network; cadvisor alone reaches the wider proxy.

`compose-bindings-test.sh` checks that the host tier has exactly the two socket holders, that the template is the
mounted one, that `docker-list` is internal, and that Prometheus is on `docker-list` and not on `docker-api`.

## Consequences

- A Prometheus taken over can list containers, their labels and their networks. It cannot read any container's
  environment, files or logs.
- The container list itself carries no environment (checked with a secret in a test container's environment).
- Tested on Docker Desktop: discovery finds a labelled session; details, logs, files, images, info, a create and
  `..` paths (plain and encoded) are refused with 403; Prometheus cannot reach `docker-api`.
