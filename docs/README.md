# Documentation

The map of what is written down and which file owns it. A fact has one owner; every other file links to it. Read
this page first, then only the file you need. The rules are in [AGENTS.md](../AGENTS.md#documentation).

## Start here

| File | Owns |
| --- | --- |
| [../README.md](../README.md) | What Spawnpoint is, how it works on one page, how to run your own |
| [../CONTEXT.md](../CONTEXT.md) | The words: host, preset, wipe, session. Use these and no synonyms |
| [../AGENTS.md](../AGENTS.md) | The rules a change must keep |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | The licence terms of a contribution |
| [decisions.md](decisions.md) | The choices in force today, one line each, with a link to each reason |
| [roadmap.md](roadmap.md) | What is built and what is only designed |

## How it works

| File | Owns |
| --- | --- |
| [architecture.md](architecture.md) | Components, the kinds of host, the start, stop, promotion and interruption flows, what runs when nobody plays, failure modes |
| [adr/README.md](adr/README.md) | The index of decision records, with each record's status |
| [costs.md](costs.md) | The cost model, its rates and what it does not cover |
| [measurements.md](measurements.md) | Measured numbers that the records and the game modules depend on. A test reads its headings |
| [prior-art.md](prior-art.md) | Other projects that were read, and what was taken from each as an idea |

## Run and operate

| File | Owns |
| --- | --- |
| [onboarding.md](onboarding.md) | Installing in an AWS account with `install.sh` |
| [runbook.md](runbook.md) | Routine operations, recovery, and the order of an apply by hand |
| [release-storage-runbook.md](release-storage-runbook.md) | Moving a deployment to content-addressed release storage, and its sweep |
| [aws-account-checklist.md](aws-account-checklist.md) | What to set in a new AWS account by hand, in the console |
| [aws-cli-checks.md](aws-cli-checks.md) | Read-only commands that prove the account settings |
| [examples/](examples/) | Example addon lists for a preset. Tests read them |

Two finished records stay because decision records link to their invariants:
[lifecycle-v2-rollout.md](lifecycle-v2-rollout.md) and [capacity-allocation-rollout.md](capacity-allocation-rollout.md).
Do not add to them.

## Code

| File | Owns |
| --- | --- |
| [../lambdas/README.md](../lambdas/README.md) | The layout of the Lambda sources and when a Lambda is the right tool |
| [../lambdas/src/handlers/api/README.md](../lambdas/src/handlers/api/README.md) | Who owns a route, the dispatcher, the ports and the wiring of the HTTP API |
| [../contract/README.md](../contract/README.md) | The wire types that the Lambdas and the panel share |
| [../workflows/README.md](../workflows/README.md) | The contract of each Step Functions workflow |
| [../server/README.md](../server/README.md) | What runs on a host and the rules its scripts keep |
| [../server/games/README.md](../server/games/README.md) | How to add a game module |
| [../server/games/ICONS.md](../server/games/ICONS.md) | The source and licence of the game marks |
| [../server/releases/README.md](../server/releases/README.md) | The release manifest and the release plan |
| [../server/worlds/README.md](../server/worlds/README.md) | The world catalog on a host and a world's directories |
| [../scripts/README.md](../scripts/README.md) | The owner and deployment scripts, and what a pipeline run may destroy |
| [../mcp/README.md](../mcp/README.md) | Which tools MCP offers and how to connect an agent |
| [../local/README.md](../local/README.md) | The local control plane, which is not built |

## Panel

| File | Owns |
| --- | --- |
| [../web/README.md](../web/README.md) | The panel's structure, routes, demo mode, how to develop and deploy it |
| [../web/PRODUCT.md](../web/PRODUCT.md) | Who the panel is for and what each screen must let them do |
| [../web/DESIGN.md](../web/DESIGN.md) | The look, the console primitives and the owner rules |
| [../web/tools/ui-audit/README.md](../web/tools/ui-audit/README.md) | The UI gate: what it runs, what fails it, how to accept a finding |
| [../web/audits/](../web/audits/) | Dated reviews by eye. The one review is of the terminal skin, which is off |

## Infrastructure

Fourteen Terraform roots, each with its own state, so a change to one cannot plan a change to another. The order
below is the order `scripts/install.sh` applies them in; each root reads the outputs of roots above it.

| Order | Root | Owns |
| --- | --- | --- |
| 1 | [terraform-bootstrap](../infra/terraform-bootstrap/README.md) | The bucket that holds Terraform state |
| 2 | [terraform-guardrails](../infra/terraform-guardrails/README.md) | The alert topic, the monthly budget, cost anomaly detection |
| 3 | [terraform-storage](../infra/terraform-storage/README.md) | The backup, release, avatar and access-log buckets; the control-plane view table |
| 4 | [terraform-domain](../infra/terraform-domain/README.md) | The Route 53 hosted zone. Only an install with a domain |
| 5 | [terraform](../infra/terraform/README.md) | The network, the host role, the launch template, the SSM documents, the two host workflows, the lifecycle table |
| 6 | [terraform-releases](../infra/terraform-releases/README.md) | The release builder and its two workflows |
| 7 | [terraform-operations](../infra/terraform-operations/README.md) | The session, watchdog, drain, host-deletion and promotion workflows, and the Lambdas around them |
| 8 | [terraform-access](../infra/terraform-access/README.md) | The access table |
| 9 | [terraform-notifications](../infra/terraform-notifications/README.md) | The notification router and its table |
| 10 | [terraform-access-api](../infra/terraform-access-api/README.md) | Sign-in, the HTTP and WebSocket APIs, the world-lifecycle workflow |
| 11 | [terraform-web](../infra/terraform-web/README.md) | The panel's bucket and CloudFront distribution. Without a domain the installer applies it before the API and once more after, because each needs the other's address |

The installer does not apply three roots:

| Root | Owns | Applied |
| --- | --- | --- |
| [terraform-identity-admin](../infra/terraform-identity-admin/README.md) | The roles that apply the pipeline's identities | By `scripts/onboard.sh` from the owner's machine, for a deployment with a GitHub pipeline |
| [terraform-github](../infra/terraform-github/README.md) | The OIDC roles of GitHub Actions | By `scripts/onboard.sh`; later changes go behind an owner gate |
| [terraform-bot](../infra/terraform-bot/README.md) | The Telegram bot and notifier | Where the group uses a chat |

The steps are in [onboarding.md](onboarding.md) and, by hand, in [runbook.md](runbook.md).
