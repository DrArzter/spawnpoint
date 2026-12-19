# What is built and what is not

This page says what the code does today and what is only designed. It is not a schedule. The milestone plan it used
to hold (M0 to M6) is finished or replaced; Git keeps it.

A claim here is **Verified** against the code in this repository. A switch that lives in a GitHub repository variable
is marked, because the repository cannot show its production value.

## Built

| Capability | Where | Decision |
| --- | --- | --- |
| Start, stop and idle stop as fenced sessions, one watchdog per session | `workflows/*-v2.asl.json.tftpl`, `lambdas/src/lifecycle/` | [0006](adr/0006-on-demand-start-and-idle-shutdown.md), [0025](adr/0025-step-functions-for-long-operations.md), [0073](adr/0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md), [0111](adr/0111-a-failed-stop-says-so-and-a-verified-stop-does-not-wait-for-ec2.md) |
| A host launched for a session by EC2 Fleet, shared by worlds that fit, drained and terminated when empty | `workflows/start-server-v2.asl.json.tftpl`, `workflows/drain-host-v2.asl.json.tftpl` | [0054](adr/0054-place-a-session-on-a-host-with-room.md), [0062](adr/0062-give-each-fleet-world-a-session-record-of-its-own.md) |
| One persistent host that stops instead of terminating. Terraform no longer creates it; the panel can delete it | `workflows/delete-host.asl.json.tftpl` | [0085](adr/0085-a-persistent-host-serves-public-worlds-too.md), [0100](adr/0100-delete-a-persistent-host-from-the-panel.md), [0126](adr/0126-operate-a-host-from-the-panel-through-fixed-actions.md) |
| Spot hosts with a session volume that moves on interruption. Behind `SPAWNPOINT_SPOT` and `SPAWNPOINT_SESSION_VOLUME`; only a game that declares `capabilities.spot` | `infra/terraform-operations/spot.tf`, `lambdas/src/handlers/spot-interruption.ts` | [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md), [0103](adr/0103-one-interruption-pipeline-for-every-game.md) |
| Game modules: Minecraft, Factorio, Project Zomboid, Valheim, Palworld | `server/games/` | [0034](adr/0034-per-game-adapter.md), [0088](adr/0088-a-game-declares-its-facts-once.md), [0109](adr/0109-a-game-is-offered-once-it-has-run-here.md) |
| Presets built into immutable releases in AWS; upstream modpacks, extra mods and GitHub release assets | `infra/terraform-releases/`, `lambdas/src/builder/` | [0042](adr/0042-preset-scoped-release-identity.md), [0068](adr/0068-normalize-upstream-modpacks-into-releases.md), [0116](adr/0116-a-preset-is-a-shared-envelope-and-a-game-spec.md) |
| Promotion with health check and automatic rollback | `workflows/promote-release.asl.json` | [0030](adr/0030-desired-and-active-release.md), [0078](adr/0078-promote-a-fleet-world-from-the-panel.md) |
| Worlds, wipes, backups, restore, archive and purge | `workflows/world-lifecycle.asl.json.tftpl` | [0040](adr/0040-reusable-presets-and-world-wipes.md), [0052](adr/0052-keep-a-release-while-a-generation-names-it.md), [0097](adr/0097-every-world-is-a-record-in-the-registry.md) |
| Release files stored by content, with a reconciler, retirement and a sweep. The layout is set by `SPAWNPOINT_RELEASE_STORAGE_LAYOUT` | `infra/terraform-operations/`, [release-storage-runbook.md](release-storage-runbook.md) | [0080](adr/0080-store-release-files-by-content.md) |
| Sign-in with email and password, Telegram or Google; linking providers to one identity; deleting an identity | `lambdas/src/handlers/api/login-providers.ts` | [0045](adr/0045-provider-neutral-login-sessions.md), [0055](adr/0055-sign-in-with-email-and-password-by-default.md), [0057](adr/0057-link-login-providers-through-the-current-identity.md), [0071](adr/0071-delete-an-identity-and-everything-that-names-it.md) |
| Owner approval, invitations, roles as owner-defined data | `lambdas/src/access/` | [0036](adr/0036-observed-visitors-and-owner-approved-access.md), [0038](adr/0038-invitation-delivery-claim.md), [0083](adr/0083-panel-roles-are-owner-defined-data.md) |
| The web console (one skin on, the terminal skin off), English and Russian, a demo mode | `web/src/` | [0059](adr/0059-separate-the-console-into-bones-and-skins.md), [0098](adr/0098-the-console-speaks-from-one-message-catalogue.md), [0106](adr/0106-a-skin-can-be-switched-off.md), [0115](adr/0115-the-console-speaks-direction-b-instrument.md) |
| Per-world game settings, whitelist, config files, console, downloads, host metrics | `lambdas/src/handlers/api/` | [0063](adr/0063-run-console-commands-through-one-ssm-document.md), [0064](adr/0064-let-a-world-carry-game-settings.md), [0065](adr/0065-hand-out-world-files-as-short-lived-links.md), [0066](adr/0066-keep-a-world-whitelist-on-its-record.md), [0093](adr/0093-a-world-keeps-its-own-config-files.md) |
| Telegram bot for one configured world; it calls the API's own routes | `lambdas/src/bot/` | [0016](adr/0016-chat-integrations.md), [0087](adr/0087-a-chat-runs-the-apis-own-routes.md) |
| MCP connection over OAuth | `mcp/`, `lambdas/src/handlers/api/mcp.ts` | [0061](adr/0061-connect-agents-through-oauth.md), [0125](adr/0125-mcp-offers-every-tool-a-person-may-call-by-its-consequence.md) |
| Notification router and the panel inbox | `infra/terraform-notifications/`, `lambdas/src/notifications/` | [0113](adr/0113-notifications-are-modules-topics-sources-and-channels.md) |
| Feature flags and a Settings page; this month's spend on Home | `lambdas/src/handlers/api/flags.ts`, `spend.ts` | [0107](adr/0107-feature-flags-in-parameter-store.md), [0124](adr/0124-the-root-home-shows-this-months-spend-to-holders-of-cost-read.md), [0127](adr/0127-a-settings-page-holds-appearance-and-the-feature-flags.md) |
| The owner's assistant conversations, behind a switch. The one-shot log question is retired | `lambdas/src/control-plane/assistant.ts` | [0096](adr/0096-the-assistant-reads-as-the-owner-and-proposes-writes.md), [0110](adr/0110-retire-the-log-question-assistant.md) |
| Install from AWS CloudShell; deploy from reviewed pull requests | `scripts/install.sh`, `.github/workflows/` | [0112](adr/0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md), [0043](adr/0043-deploy-production-from-reviewed-pull-requests.md) |
| Budget, alarms and per-host Prometheus and Grafana | `infra/terraform-guardrails/`, `server/observability/` | [0015](adr/0015-observability-and-alerting.md), [0121](adr/0121-the-observability-tier-holds-no-socket-a-game-can-reach.md) |

## Designed, not built

| Capability | State today | Decision |
| --- | --- | --- |
| Update proposals: resolve new mod versions, show the difference, approve | No code | [0028](adr/0028-update-proposals.md), [0118](adr/0118-a-preset-picks-its-mods-from-a-source-its-game-names.md) (its update drafts) |
| Preview environment for each proposal | No code | [0029](adr/0029-preview-environments.md) |
| A public pack site with a changelog and history | A release carries its `client.zip`; the panel and `/pack` give a short-lived link | [0013](adr/0013-modpack-distribution.md) |
| Discord | No bot and no sign-in provider | [0016](adr/0016-chat-integrations.md) |
| Linking a game account or a network account; removing a link | Only login providers link | [0022](adr/0022-minecraft-account-as-linked-identity.md), [0057](adr/0057-link-login-providers-through-the-current-identity.md) |
| A whitelist derived from linked accounts | The whitelist is typed in each world's tab | [0022](adr/0022-minecraft-account-as-linked-identity.md), [0066](adr/0066-keep-a-world-whitelist-on-its-record.md) |
| A world picker in the Telegram bot | The bot serves the one world in its configuration | [0087](adr/0087-a-chat-runs-the-apis-own-routes.md) |
| Game telemetry in the panel | The Metrics tab shows host metrics from CloudWatch only | none |
| Requests for a higher role; blocking a person | Invitations are built; these two are not | [0050](adr/0050-default-role-on-sign-in-and-elevation-requests.md) |
| Restart a session and keep its host | Not built as a session operation. A host action restarts one world's game in place | [0051](adr/0051-restart-a-session-without-releasing-the-host.md), [0126](adr/0126-operate-a-host-from-the-panel-through-fixed-actions.md) |
| Spaces: another group's hosts in an AWS account it brings | No code | [0070](adr/0070-give-each-group-a-space-in-an-aws-account-it-brings.md) |
| A local control plane on LocalStack | [`local/`](../local/README.md) holds a plan only | [0031](adr/0031-first-class-local-control-plane.md) |
| SPT as a game | No code | [0041](adr/0041-evaluate-spt-profile-backed-adapter.md) |
| A telnet probe transport | HTTP and A2S probes are built | [0076](adr/0076-http-and-telnet-probe-transports.md) |

## Decision records whose status line is behind the code

The index in [adr/README.md](adr/README.md) repeats each record's own status line. These records are built further
than that line says. The records are a history, so this page states the difference and does not change them.

| Record | Status line | Code today |
| --- | --- | --- |
| [0012](adr/0012-web-control-panel.md) | "the bot starts the machines itself" | The bot calls the API's start route ([0087](adr/0087-a-chat-runs-the-apis-own-routes.md)) |
| [0080](adr/0080-store-release-files-by-content.md) | Proposed | Readers, writer, reconciler, retirement and sweep exist |
| [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md) | Proposed | Built, behind two switches |
| [0113](adr/0113-notifications-are-modules-topics-sources-and-channels.md) | Proposed | The router, the table and the panel inbox exist |
| [0119](adr/0119-a-deleted-preset-leaves-its-worlds-and-frees-the-releases-no-one-holds.md) | Proposed | Preset deletion and release retirement exist |
