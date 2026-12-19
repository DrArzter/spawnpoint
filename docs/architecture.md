# Architecture

How Spawnpoint is built today. Each statement is checked against the code in this repository; a switch that lives in
a GitHub repository variable is named, because the repository cannot show its production value. The words are those
of [CONTEXT.md](../CONTEXT.md). The diagram is in the [README](../README.md#how-it-works). What is not built is in
[roadmap.md](roadmap.md).

## Principles

- **Nothing runs when nobody plays.** No process in the control plane stays up. See
  [What runs when nobody plays](#what-runs-when-nobody-plays).
- **State is separate from compute.** A host is disposable. Worlds, backups and releases are in S3.
- **One API, thin clients.** The panel, the bot and MCP hold no rules; they call the API
  ([ADR-0012](adr/0012-web-control-panel.md), [ADR-0087](adr/0087-a-chat-runs-the-apis-own-routes.md)).
- **Immutable releases, mutable pointers.** A release never changes. A wipe points at its desired and its active
  release ([ADR-0030](adr/0030-desired-and-active-release.md)).
- **Terraform owns resources, not data.** Releases, worlds and hosts launched for a session are never Terraform's
  business ([ADR-0011](adr/0011-terraform-for-infrastructure.md)).
- **Build it, do not import it.** The one exception is the game container image
  ([ADR-0003](adr/0003-build-not-reuse.md), [ADR-0005](adr/0005-containerised-game-server.md)).

Not goals: a commercial hosting product, an uptime target, Kubernetes
([ADR-0014](adr/0014-no-kubernetes.md)), or a second environment.

## Components

| Component | Runs on | Responsibility |
| --- | --- | --- |
| Control-plane API | API Gateway (HTTP) + one Lambda | The only thing that changes state for a person. It authenticates every request and checks the route's declared permission in one dispatcher ([lambdas/src/handlers/api/README.md](../lambdas/src/handlers/api/README.md)) |
| Panel reload channel | API Gateway (WebSocket) + Lambda | Tells an open panel that a table changed ([ADR-0104](adr/0104-the-tables-send-the-panels-reload-message.md)) |
| Operations | Step Functions Standard | Start, stop, idle watchdog, host drain, host delete, promotion, world lifecycle, release build and preset catalogue ([workflows/README.md](../workflows/README.md), [ADR-0025](adr/0025-step-functions-for-long-operations.md)) |
| Session state | DynamoDB `spawnpoint-lifecycle-v2` | A fenced lease and a session record per world, and the placement of sessions on hosts ([ADR-0062](adr/0062-give-each-fleet-world-a-session-record-of-its-own.md)) |
| Control-plane view | EventBridge + projector Lambda + DynamoDB `spawnpoint-control-plane-view` | Event history, the current view the panel reads, and one record per operation ([ADR-0049](adr/0049-project-control-plane-events-into-dynamodb.md), [ADR-0105](adr/0105-every-operation-writes-its-own-record.md)) |
| Access directory | DynamoDB `spawnpoint-access` | Identities, linked login providers, roles, direct grants, invitations, login sessions |
| Release store | S3, versioned | Immutable releases per preset, world records (`worlds/<id>/world.json`), and each wipe's desired and active release. `spawnpoint-release-refs` counts who names each file ([ADR-0080](adr/0080-store-release-files-by-content.md)) |
| Backup store | S3, versioned | World archives, verified after upload |
| Hosts | EC2, Docker Compose | A host launched for a session from the `spawnpoint-fleet-host` launch template, or the one persistent host. Several worlds share a host that has room ([ADR-0054](adr/0054-place-a-session-on-a-host-with-room.md)) |
| Game modules | `server/games/<game>/` | What differs between games: image, ports, probe, save paths, settings ([server/games/README.md](../server/games/README.md)) |
| Address | Host scripts in `server/connectivity/` | Publishes a world's address at start and withdraws it at stop: a public address, a Route 53 name, or a ZeroTier address ([ADR-0033](adr/0033-connectivity-as-a-strategy.md)) |
| Notifications | EventBridge + SNS + router Lambda + DynamoDB `spawnpoint-notifications` | Turns execution events and alerts into each person's inbox ([ADR-0113](adr/0113-notifications-are-modules-topics-sources-and-channels.md)). A separate notifier Lambda sends Telegram messages where a bot is installed |
| Telegram bot | Lambda behind a Function URL | Commands for one configured world. It calls the API's own routes |
| MCP | The API Lambda, `POST /mcp` | OAuth with PKCE. Scopes limit the tools; the person's permissions decide each call ([ADR-0061](adr/0061-connect-agents-through-oauth.md), [mcp/README.md](../mcp/README.md)) |
| Panel | S3 + CloudFront | Static files. In an install without a domain, CloudFront also fronts the API |
| Observability | Prometheus and Grafana on each host; CloudWatch; AWS Budgets | The host tier comes up with the host's first session and stays while the host runs ([ADR-0121](adr/0121-the-observability-tier-holds-no-socket-a-game-can-reach.md)). CloudWatch alarms and the budget outlive every host |

The owner scripts in `scripts/` (`start-server.sh`, `promote-release.sh` and others) call AWS directly, not the API.
They need AWS credentials and are tools for the owner only.

## Hosts and world data

| | Launched host | Persistent host |
| --- | --- | --- |
| Created by | The start workflow, through EC2 Fleet | Nothing in this repository. Terraform let it go; the panel can delete it ([ADR-0100](adr/0100-delete-a-persistent-host-from-the-panel.md)) |
| After its last session | Drained and terminated | Stopped |
| World data | Restored from the world's newest archive in S3 at start, archived back at stop | On the host's data volume, and archived to S3 at stop |
| Market | On-demand, or Spot where it is switched on | On-demand |
| Address kinds | Public address or Route 53 name | Those two, and ZeroTier ([ADR-0085](adr/0085-a-persistent-host-serves-public-worlds-too.md)) |

Spot is built behind two switches, `SPAWNPOINT_SESSION_VOLUME` and `SPAWNPOINT_SPOT`. With both on, a cold session of
a game that declares `capabilities.spot` runs on a Spot host and keeps its world on a session volume, an EBS volume
that lives as long as the session ([ADR-0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md)).

## Flow 1: start

1. A surface calls the API's start route with an identity. The API checks the permission and starts
   `spawnpoint-start-server-v2`.
2. The workflow takes the world's lease and opens a session. A second start while one runs joins it or is refused; it
   never starts a second session.
3. Placement: the world goes on a ready host that has room, or the workflow launches a host that fits the game's
   footprint. Where Spot is on, the workflow asks for Spot first for a cold session.
4. The workflow runs the host workflow `spawnpoint-start-server` as a child. Through SSM, the host brings the release's
   files and the world's data, starts the game container, and waits for the game's own probe to answer.
5. The host publishes the world's address.
6. The workflow commits the release as active, starts the session's watchdog, and reports ready.
7. A failure after placement runs a compensating stop, so a failed start leaves no host running.

A start is not ready until the game answers its probe **and** the address is published.

## Flow 2: stop

1. The watchdog execution probes the player count for as long as the session lasts. A failed probe counts as "not
   empty". After several empty readings in a row it starts the stop. A person can also ask for a stop.
2. The host checks the players again, saves the world, stops the container, archives the world, uploads the archive
   and verifies it. The stop succeeds only when the archive is verified
   ([ADR-0073](adr/0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md)).
3. The host withdraws the address. The workflow closes the session and releases the placement.
4. The persistent host stops. A launched host with no session left is drained and terminated; a sweeper removes a
   launched host that was left behind.

The order matters. Archiving before the container stops risks a half-written world. Removing the host before the
archive is verified risks a silent backup failure ([ADR-0010](adr/0010-world-persistence-and-backups.md)).

## Flow 3: promotion

1. An owner points a wipe at another release. The workflow checks that the release exists and is not already active.
2. It backs up and stops the world, then starts it on the new release.
3. If the game passes its health check, the release is committed as active. A world that was stopped before the
   promotion is stopped again.
4. If not, the workflow starts the previous release the same way and resets the desired release
   ([ADR-0030](adr/0030-desired-and-active-release.md), [ADR-0078](adr/0078-promote-a-fleet-world-from-the-panel.md)).

The client pack is built when the release is built, not at promotion. It is a file in the release, handed out as a
short-lived link.

## Flow 4: Spot interruption

Only where Spot is switched on. AWS gives about two minutes of notice. The host saves the world to its session volume
([ADR-0103](adr/0103-one-interruption-pipeline-for-every-game.md)). When the host is gone, the interruption handler
runs the start again for the same session with the same volume, on a new host. If the move cannot start, the next
start restores the last S3 archive. The steps are in [workflows/README.md](../workflows/README.md#spot-interruption);
a measured run is in [measurements.md](measurements.md).

## What runs when nobody plays

**Nothing.** There is no process anywhere in this system that has to stay up. That is the central claim of the
design, and it is worth being able to defend component by component, because the obvious implementation of almost
every component here would have needed a permanent one.

### Zero fixed compute

| Component | Why nothing runs |
| --- | --- |
| Web panel | Static files on S3 behind CloudFront. No server, no rendering, no process |
| Telegram bot | **Webhook**, not long polling. Telegram POSTs to the endpoint |
| Control-plane API | API Gateway in front of one Lambda |
| Long operations | Step Functions state machines. A `Wait` state costs nothing while waiting, unlike a Lambda polling in a loop — which is why this row belongs here rather than in the table below. See [ADR-0025](adr/0025-step-functions-for-long-operations.md) |
| Release pipeline | Standard Workflows started explicitly: a GitHub Action or the panel for a build, the panel for a promotion. Idle otherwise |
| Idle watchdog | A Step Functions execution per session, launched by the start and ending with the stop. Its `Wait` states cost nothing |
| Interruption handler | EventBridge rules on the Spot notice, where Spot is switched on. Nothing polls for it |
| Identity | Login verification runs only on Lambda requests; there is no continuously billed identity service |
| Link and token state | DynamoDB in **on-demand** capacity mode |
| Control-plane view | EventBridge invokes a projector only when provider state changes; it writes DynamoDB, emits a sanitized invalidation to ticket-protected WebSockets, and one-shot Step Functions retries reconciliation after a stopped host or failed operation outlives its lease |
| The game server itself | Started on request, stopped when idle. See [ADR-0006](adr/0006-on-demand-start-and-idle-shutdown.md) |

Two of those rows are also traps, and are decisions rather than details:

- **DynamoDB must stay in on-demand mode.** Provisioned capacity is billed continuously, which would quietly
  reintroduce exactly what this section exists to prevent.
- **The watchdog lives exactly as long as its session.** A rule firing every few minutes forever would be cheap, but
  it is a process-shaped thing pretending not to be one; one execution per session, started and ended with it, is free.

### Billed continuously anyway — and it is all storage

Distinct question from "what runs", and the one that actually shapes the bill:

| Item | Note |
| --- | --- |
| EBS volumes of the persistent host | Only where that host exists. Billed whether it runs or not. A launched host leaves no volume behind |
| S3: releases, backups, site | Cheap, and grows with retained releases and worlds |
| Route 53 hosted zone | Only when the deployment has a domain |
| CloudWatch stored logs | Which is why retention is finite and short |
| Overlay network account | Only for ZeroTier worlds. Free tier, but the membership exists continuously |

So the honest summary: **no fixed compute, and a few US dollars a month of fixed storage.** See [docs/costs.md](costs.md).

### What was given up to keep it that way

This property was not free. Each of these is the more capable option, and each was declined because it needs
something permanently up:

| Declined | Would have cost | Recorded in |
| --- | --- | --- |
| A gateway-connected Discord bot, able to react to ordinary messages | A process holding a WebSocket, always | [ADR-0016](adr/0016-chat-integrations.md) |
| Telegram long polling, which needs no public endpoint or certificate | A process, always | [ADR-0016](adr/0016-chat-integrations.md) |
| A proxy holding the player's connection while the server boots — the nicest possible wake | A process, always | [ADR-0006](adr/0006-on-demand-start-and-idle-shutdown.md) |
| Self-hosted Prometheus and Grafana, with far better dashboards | A host, always | [ADR-0015](adr/0015-observability-and-alerting.md) |
| A ready-made hosting panel such as Pterodactyl | A host, always | [ADR-0003](adr/0003-build-not-reuse.md) |
| Kubernetes | A control plane, roughly $70 a month before any node | [ADR-0014](adr/0014-no-kubernetes.md) |
| A private subnet, which is the conventional posture | A NAT Gateway, roughly $32 a month | [ADR-0032](adr/0032-on-demand-single-instance.md) |

Seven temptations, one rule, applied consistently. That consistency is why the fixed cost is storage and nothing else.

## Security posture

| Concern | Position |
| --- | --- |
| Inbound network | Both security groups open each game module's own port to `0.0.0.0/0`; the configured host also opens the slot port range (30010–32559, TCP and UDP). A ZeroTier world publishes its game ports on the overlay address alone and RCON stays on loopback, so an open port serves only a public world, and the host refuses a non-gating adapter without declared auth. SSH is never public. See [ADR-0007](adr/0007-ssm-instead-of-ssh.md), [ADR-0024](adr/0024-connectivity-modes.md), [ADR-0085](adr/0085-a-persistent-host-serves-public-worlds-too.md) and `infra/terraform/network.tf` |
| Who may join the game | **`online-mode=false`**, so Minecraft itself verifies nothing: the whitelist keeps out unknown names, not unknown people. The **network is the access boundary** — see the connectivity mode below. `enforce-whitelist=true` kicks anybody removed from the world's whitelist. See [ADR-0022](adr/0022-minecraft-account-as-linked-identity.md), [ADR-0066](adr/0066-keep-a-world-whitelist-on-its-record.md) |
| Connectivity mode | Pluggable: raw address, DNS on an owned domain, or an overlay network with no inbound port. Only the overlay mode supplies the gate that `online-mode=false` depends on, so it is the mode for any world worth keeping. See [ADR-0024](adr/0024-connectivity-modes.md) |
| Operator privileges | `ops.json` is kept empty or near-empty. In offline mode an op entry is a name anybody reaching the port can claim, so administration goes through RCON from the control plane instead |
| Host access | SSM Session Manager and Run Command only. No key pair on the instance |
| Instance permissions | Instance profile scoped to the two buckets it needs, and nothing else |
| Lambda permissions | Per-function roles. SSM send limited to instances carrying the project tag |
| Who may act | Roles are records the Owner defines; viewer, player, operator and owner are the built-in defaults, and only Owner is protected. An identity may also hold direct grants. A person is authorised only once an Owner has approved them. See [ADR-0036](adr/0036-observed-visitors-and-owner-approved-access.md), [ADR-0083](adr/0083-panel-roles-are-owner-defined-data.md) |
| Identity | The access Lambda verifies an email and password against a salted scrypt hash, or a Telegram OIDC token or Mini App `initData`, or a Google token where a client id is set. The webhook secret authenticates bot transport; every surface then resolves the same account in the access directory. See [ADR-0045](adr/0045-provider-neutral-login-sessions.md), [ADR-0055](adr/0055-sign-in-with-email-and-password-by-default.md) |
| Account linking | A signed-in person links login providers to their own identity by proving each one ([ADR-0057](adr/0057-link-login-providers-through-the-current-identity.md)). Game and network accounts have no linking route yet, and no link can be removed; the one-time code of [ADR-0019](adr/0019-account-linking.md) is superseded. Linking grants no privilege and never changes a role |
| Browser sign-in | The email-and-password form is the default and also registers; Telegram is the alternative button. Either is exchanged for a 15-minute access token and a 30-day HttpOnly refresh credential. Authentication creates at most a Visitor/access candidate; Owner approval creates the identity and role. An email address is a sign-in name, not a verified channel, until a sender exists ([ADR-0020](adr/0020-email-channel.md)) |
| Secrets | Bot tokens and RCON password in SSM Parameter Store, encrypted. Never in Terraform state or the repository |
| Public surfaces | The panel's static files are public; the API requires an identity on every request except the sign-in routes |
| Audit | CloudTrail records every SSM command and every API call. Operations record their requester |
| Data | Personal data is held to authorise, attribute and contact a person. Per identity: display name, email address, scrypt password hash, Telegram user ID, Google subject, login sessions, OAuth tokens (as hashes), notification subscriptions, appearance, and one avatar picture in a private bucket ([ADR-0084](adr/0084-an-identity-owns-its-avatar.md)). Per world: the Minecraft player names on its whitelist, and the display name of the person who last changed settings or the whitelist. Command and backup-download records copy the display name. An Owner deletes a person with `POST /access/identities/{identityId}/delete`, which removes the records that name them and their avatar. There is no unlink route. See [ADR-0071](adr/0071-delete-an-identity-and-everything-that-names-it.md) and [ADR-0066](adr/0066-keep-a-world-whitelist-on-its-record.md) |

## Failure modes

| Failure | Detection | Effect | Response |
| --- | --- | --- | --- |
| Spot interruption, where Spot is on | Interruption notice | The session pauses | The session moves to a new host with its session volume. If the move cannot start, the next start restores the last S3 archive. See [ADR-0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md), [ADR-0103](adr/0103-one-interruption-pipeline-for-every-game.md) |
| Capacity unavailable at start | Start operation fails | Cannot play | The fleet request names requirements, not one instance type. A Spot request without capacity falls back to on-demand once. See [ADR-0054](adr/0054-place-a-session-on-a-host-with-room.md), [workflows/README.md](../workflows/README.md) |
| Instance boots, container does not | Health check timeout | Server unreachable | Announce failure; if caused by a promotion, roll back automatically |
| Bad mod promoted | Health check, or crash loop alarm | Server unusable | Automatic rollback to the previous release |
| Connection string not published | Start operation never reaches ready | Up but unreachable | Operation reports failure; in DNS mode the raw address is the fallback |
| Overlay coordination service unavailable | New device cannot join | Newcomers blocked, existing devices unaffected | Owner can switch connectivity mode and restart. See [ADR-0024](adr/0024-connectivity-modes.md) |
| Wrong world's release applied to a world's save | Reconciliation refuses on mismatch | Would corrupt a world | Required world parameter, never defaulted, plus a pre-flight check. See [ADR-0023](adr/0023-multiple-worlds.md) |
| Idle check misreads player count | — | Players disconnected mid-session | N consecutive readings required; failed read counts as not empty |
| Stop path fails | The workflow's failed and timed-out alarms; a failed stop says so ([ADR-0111](adr/0111-a-failed-stop-says-so-and-a-verified-stop-does-not-wait-for-ec2.md)) | Money burned | Alarm to `spawnpoint-alert`; the budget as backstop |
| Backup fails silently | Archive verification | No recovery point | Alarm to chat. Treated as the most serious failure here |
| World corruption noticed late | Players report | Data loss | Graded backup retention: daily, weekly, monthly |
| Volume or region loss | — | Total loss of the volume | Restore from S3 archive into a new volume |
| **Account closure** | Billing notice, or silence | Total loss of everything, including the backups | Paid Plan rather than Free Plan, and one copy of the world held outside AWS. See [docs/costs.md](costs.md) |
| Chat platform outage | Commands time out | No chat control | The panel and the owner scripts remain available |
| Telegram sign-in outage | Telegram login and bot commands fail | No chat control; no new Telegram browser sessions | Email-and-password sign-in continues; existing browser sessions continue until token expiry |
