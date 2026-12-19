# Spawnpoint

A panel that runs private game servers on AWS for a group of friends. A player asks for a world; Spawnpoint launches a
host for it, starts the game, and gives the address. When the last player leaves, it saves the world to S3 and removes
the host. Between sessions the group pays for storage only.

The name is a working title.

## What it does

- **Worlds on demand.** A start launches an EC2 host for the session, or places the world on a host that has room. A
  watchdog stops the world after it stays empty, and a stop counts only when the backup is verified.
- **Five games behind one lifecycle.** Minecraft, Factorio, Project Zomboid, Valheim and Palworld each have a game
  module in [`server/games/`](server/games/README.md). A deployment offers a game to players once it has run there.
- **Presets and releases.** A preset describes a game setup and its mods. AWS builds it into an immutable release.
  A world is created from a release, and a promotion that fails its health check rolls back.
- **Wipes and backups.** Each world keeps its own wipes and backups. An owner can restore a backup into a new wipe,
  archive a world or purge it.
- **One panel, three ways in.** The browser panel, a Telegram bot and agents over MCP call the same API with the
  same permission checks.
- **Access by approval.** People sign in with an email and password, with Telegram, or with Google where it is
  configured. An Owner approves them and gives a role. Roles are data that the Owner defines.
- **Per-world tools.** Game settings, whitelist, config files, a console that records who ran what, host metrics,
  and short-lived download links for mods and backups.
- **Cost guardrails.** A monthly budget, alarms on failed workflows and unusual egress, and this month's spend on the
  panel's home page.

What is built and what is only designed: [docs/roadmap.md](docs/roadmap.md).

## What it looks like

The panel has a demo that needs no account and touches no AWS resource. Add `?demo` to the panel address, for example
<https://spawnpoint.drarzter.dev/?demo>. It runs the real interface on an in-memory control plane.

The look is a dense console: a top bar with the game switcher, an icon rail, tables that open into resource pages,
light and dark themes. The design rules are in [web/DESIGN.md](web/DESIGN.md).

## How it works

```mermaid
flowchart LR
    subgraph Surfaces
        WEB[Web panel<br/>browser and Telegram Mini App]
        TG[Telegram bot]
        MCP[MCP clients<br/>OAuth connection]
    end

    subgraph ControlPlane["Control plane"]
        API[API Gateway + Lambda<br/>every rule and permission]
        SFN[Step Functions Standard<br/>start, stop, promote, world lifecycle]
        BUS[EventBridge: execution events<br/>SNS: alerts]
        NOTE[Projector and notification router]
    end

    subgraph Data
        REL[(S3: releases, world records,<br/>desired + active release)]
        BAK[(S3: world backups)]
        SITE[(S3 + CloudFront: panel)]
        DDB[(DynamoDB: access, sessions,<br/>control-plane view, notifications)]
    end

    subgraph Runtime
        EC2[EC2 hosts<br/>launched per session, or one persistent host<br/>Docker: game server]
        NET[Address per world<br/>public address, Route 53 name or ZeroTier]
        CW[CloudWatch<br/>metrics and alarms]
    end

    WEB --- SITE
    WEB --> API
    TG --> API
    MCP --> API
    API --> SFN
    API --> DDB
    API --> REL
    SFN --> DDB
    SFN -->|launch, stop, terminate| EC2
    SFN -->|SSM Run Command| EC2
    REL -->|release files| EC2
    EC2 -->|world archive| BAK
    EC2 --- NET
    EC2 --> CW
    CW --> BUS
    SFN --> BUS
    BUS --> NOTE
    NOTE --> DDB
    NOTE --> TG
```

Nothing in the control plane runs between requests: the panel is static files, the API and the bot are Lambda
functions, and long operations are Step Functions executions.

| Flow | Trigger | What happens |
| --- | --- | --- |
| Start | A request from a surface, with an identity | Take the lease and open a session → place the world on a host with room, or launch one → bring the release's files and the world's last archive to the host → start the game and wait for its health check → publish the address → start the session's watchdog |
| Stop | The world stays empty for several checks, or a request | Check players again → save the world → archive it to S3 and verify the archive → withdraw the address → close the session → stop the persistent host, or drain and terminate a launched host that is now empty |
| Promote | An owner points a wipe at another release | Check the release exists → back up → stop → start on the new release → health check → commit it as active, or roll back to the previous release the same way |
| Restore | An owner picks a backup | The backup becomes a new wipe of the same world, on the release that made the backup. The old wipe is kept |
| Spot interruption | AWS reclaims a Spot host (where Spot is switched on) | The world's session volume moves to a new host and the session continues |

Each step, the failure modes and the security posture: [docs/architecture.md](docs/architecture.md).

## Run your own

You need only an AWS account. Open AWS CloudShell in the AWS console and paste two lines:

```bash
git clone https://github.com/DrArzter/spawnpoint.git
./spawnpoint/install.sh
```

The installer asks before each step and prints the panel address and a one-time Owner link at the end. No domain, chat
account or GitHub account is needed. Options, updates, your own domain and the GitHub pipeline:
[docs/onboarding.md](docs/onboarding.md). What it costs: [docs/costs.md](docs/costs.md).

## Work on it

```bash
scripts/check.sh        # every local check; needs Docker and Node, no AWS credentials
scripts/check.sh fast   # the same without the Terraform checks
```

CI runs the same script on every pull request. After the check passes on `main`, GitHub Actions deploys only the
changed parts ([ADR-0043](docs/adr/0043-deploy-production-from-reviewed-pull-requests.md)).

| Directory | Holds |
| --- | --- |
| [`web/`](web/README.md) | The panel (React, Vite) |
| [`lambdas/`](lambdas/README.md) | The API, the bot and the workflow tasks |
| [`contract/`](contract/README.md) | Types that the API, the Lambdas and the panel share |
| [`workflows/`](workflows/README.md) | Step Functions definitions |
| [`server/`](server/README.md) | What runs on a host: game modules, scripts, Compose files |
| [`infra/`](docs/README.md#infrastructure) | One Terraform root per part of the system |
| [`mcp/`](mcp/README.md) | The MCP connection for agents |
| [`scripts/`](scripts/README.md) | The installer, owner tools and deploy helpers |

Rules for contributors and agents are in [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Read more

| Document | Read it for |
| --- | --- |
| [docs/README.md](docs/README.md) | The index of every document |
| [docs/architecture.md](docs/architecture.md) | Components, flows, security and failure modes |
| [docs/decisions.md](docs/decisions.md) | The current choices, each with its decision record |
| [docs/roadmap.md](docs/roadmap.md) | What is built and what is not |
| [docs/runbook.md](docs/runbook.md) | How to operate a deployment |
| [docs/costs.md](docs/costs.md) | The cost model |
| [CONTEXT.md](CONTEXT.md) | The vocabulary: one word for each thing |

## Licence

[AGPL-3.0](LICENSE). Contributions come under the agreement in [CONTRIBUTING.md](CONTRIBUTING.md), so the
project can also be offered under another licence ([ADR-0099](docs/adr/0099-agpl-licence-with-a-contributor-agreement.md)).
A game server Spawnpoint starts is a separate program under its own terms.
The game marks are game-icons.net symbols under CC BY 3.0, credited in [server/games/ICONS.md](server/games/ICONS.md).
