# Current choices

The choices Spawnpoint stands on today, one or two lines each, with the decision record that holds the reasons.
Read this page first; open a record only for the choice you are about to change.

- A record is history and is not edited. A new choice gets a new record, and this page changes in the same change.
- The full list with each record's status is [adr/README.md](adr/README.md). What is built is [roadmap.md](roadmap.md).
- The words are those of [CONTEXT.md](../CONTEXT.md).

## Foundations

- **AWS, one account, one environment.** [0002](adr/0002-host-on-aws.md)
- **Built, not assembled from a hosting template.** The game container image is the one borrowed part. [0003](adr/0003-build-not-reuse.md), [0005](adr/0005-containerised-game-server.md)
- **Nothing runs when nobody plays.** No Kubernetes, no always-on process. [0006](adr/0006-on-demand-start-and-idle-shutdown.md), [0014](adr/0014-no-kubernetes.md)
- **Terraform owns resources, never data.** One root per part of the system. [0011](adr/0011-terraform-for-infrastructure.md)
- **Hosts are reached through SSM, never SSH.** Host input travels as SSM document parameters with fixed patterns. [0007](adr/0007-ssm-instead-of-ssh.md), [0082](adr/0082-host-steps-run-through-ssm-documents.md)
- **DynamoDB, on-demand, with the AWS owned key.** [0046](adr/0046-keep-dynamodb-until-relational-needs-arrive.md), [0101](adr/0101-dynamodb-tables-use-the-aws-owned-key.md)
- **AGPL-3.0 with a contributor agreement.** [0099](adr/0099-agpl-licence-with-a-contributor-agreement.md)
- **Decisions are recorded; measurements live outside the records.** [0001](adr/0001-record-architecture-decisions.md)

## Sessions and hosts

- **Long operations are Step Functions Standard workflows; a Lambda answers now.** [0025](adr/0025-step-functions-for-long-operations.md)
- **A session is fenced.** One lease and one session record per world, one watchdog per session. [0062](adr/0062-give-each-fleet-world-a-session-record-of-its-own.md)
- **A start places its session on a host with room, or launches one that fits.** A launched host is drained and terminated when empty. [0048](adr/0048-one-instance-per-active-world.md), [0054](adr/0054-place-a-session-on-a-host-with-room.md)
- **A stop succeeds only when the world's archive is verified.** A failed stop says so. [0010](adr/0010-world-persistence-and-backups.md), [0073](adr/0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md), [0111](adr/0111-a-failed-stop-says-so-and-a-verified-stop-does-not-wait-for-ec2.md)
- **A stop may disconnect players only for a holder of `session.stop.force`.** [0081](adr/0081-a-stop-may-disconnect-players.md)
- **Spot for cold launched hosts, with a session volume.** One interruption pipeline for every game. Record status: Proposed; the code is built behind switches. [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md), [0103](adr/0103-one-interruption-pipeline-for-every-game.md)
- **One persistent host may remain.** It serves public worlds too, and the panel can delete it. [0085](adr/0085-a-persistent-host-serves-public-worlds-too.md), [0100](adr/0100-delete-a-persistent-host-from-the-panel.md)
- **A host's checkout follows the deployed commit at session start.** [0067](adr/0067-bring-a-host-checkout-to-the-deployed-commit-at-session-start.md)
- **A host is operated from the panel through fixed actions.** [0126](adr/0126-operate-a-host-from-the-panel-through-fixed-actions.md)
- **Every operation writes its own record, and the tables tell the panel to reload.** [0049](adr/0049-project-control-plane-events-into-dynamodb.md), [0104](adr/0104-the-tables-send-the-panels-reload-message.md), [0105](adr/0105-every-operation-writes-its-own-record.md)

## Address

- **How a world is reached is a strategy per world:** a public address, a DNS name or an overlay. The game's own authentication limits the choice. [0024](adr/0024-connectivity-modes.md), [0033](adr/0033-connectivity-as-a-strategy.md)
- **A stopped world's DNS name points at a parked address.** [0086](adr/0086-a-stopped-worlds-name-points-at-a-parked-address.md)

## Games

- **A game is a module that declares its facts once.** Game rules live in the module; platform code names no game. [0034](adr/0034-per-game-adapter.md), [0088](adr/0088-a-game-declares-its-facts-once.md), [0090](adr/0090-game-rules-live-in-the-module.md)
- **A record that names no game is Minecraft.** [0089](adr/0089-a-record-that-names-no-game-belongs-to-the-legacy-module.md)
- **A game declares what its launch needs, and is offered once it has run in this deployment.** [0108](adr/0108-a-game-declares-what-its-launch-needs.md), [0109](adr/0109-a-game-is-offered-once-it-has-run-here.md)
- **Probes share a transport, not a parser:** RCON, A2S, HTTP. [0075](adr/0075-a2s-as-a-probe-transport.md), [0076](adr/0076-http-and-telnet-probe-transports.md)
- **An egg from another panel is a reference, never a runtime.** [0074](adr/0074-eggs-are-a-reference-not-a-runtime.md)
- **A game container keeps only the powers its start needs.** Root in a container is nobody on the host. [0120](adr/0120-a-game-container-keeps-only-the-powers-its-start-needs.md), [0122](adr/0122-root-in-a-container-is-nobody-on-the-host.md)

## Presets, releases and worlds

- **A release is immutable.** A wipe has a desired release and an active release, and promotion moves between them with rollback. [0008](adr/0008-versioned-mod-releases.md), [0030](adr/0030-desired-and-active-release.md), [0078](adr/0078-promote-a-fleet-world-from-the-panel.md)
- **A preset is a shared envelope and a game's own spec.** Release identity is `preset@version`. [0042](adr/0042-preset-scoped-release-identity.md), [0116](adr/0116-a-preset-is-a-shared-envelope-and-a-game-spec.md)
- **Preset sources are normalised before a build; upstream modpacks become ordinary releases.** [0047](adr/0047-normalize-preset-sources-before-building.md), [0068](adr/0068-normalize-upstream-modpacks-into-releases.md), [0077](adr/0077-pin-extra-mods-on-top-of-an-upstream-modpack.md), [0079](adr/0079-pin-an-addon-to-a-github-release-asset.md)
- **Players may have a mod set of their own.** [0069](adr/0069-give-players-a-mod-set-of-their-own.md)
- **A preset picks its mods from a source its game names.** Record status: Proposed; partly built. [0118](adr/0118-a-preset-picks-its-mods-from-a-source-its-game-names.md)
- **Release files are stored by content and freed only when no release names them.** Record status: Proposed; built. [0080](adr/0080-store-release-files-by-content.md)
- **A world is created from a preset; a wipe is one save lineage.** A release is kept while a wipe names it. [0040](adr/0040-reusable-presets-and-world-wipes.md), [0052](adr/0052-keep-a-release-while-a-generation-names-it.md)
- **Every world is a record in the registry.** It carries its game settings, whitelist and config files. [0097](adr/0097-every-world-is-a-record-in-the-registry.md), [0064](adr/0064-let-a-world-carry-game-settings.md), [0066](adr/0066-keep-a-world-whitelist-on-its-record.md), [0093](adr/0093-a-world-keeps-its-own-config-files.md)
- **A deleted preset leaves its worlds.** Record status: Proposed; built. [0119](adr/0119-a-deleted-preset-leaves-its-worlds-and-frees-the-releases-no-one-holds.md)
- **World files are handed out as short-lived links.** [0065](adr/0065-hand-out-world-files-as-short-lived-links.md)

## People and access

- **Login sessions do not depend on the provider.** Email and password by default; Telegram and Google are optional. [0045](adr/0045-provider-neutral-login-sessions.md), [0055](adr/0055-sign-in-with-email-and-password-by-default.md), [0056](adr/0056-verify-and-link-password-credentials.md), [0058](adr/0058-sign-in-with-google.md)
- **A person links further providers through the identity they are signed in to.** [0057](adr/0057-link-login-providers-through-the-current-identity.md)
- **A visitor is observed; an Owner grants access.** [0036](adr/0036-observed-visitors-and-owner-approved-access.md), [0050](adr/0050-default-role-on-sign-in-and-elevation-requests.md)
- **Panel roles are data the Owner defines.** [0083](adr/0083-panel-roles-are-owner-defined-data.md)
- **An invitation is claimed once.** [0038](adr/0038-invitation-delivery-claim.md)
- **An identity owns its avatar, and can be deleted with everything that names it.** [0084](adr/0084-an-identity-owns-its-avatar.md), [0071](adr/0071-delete-an-identity-and-everything-that-names-it.md)

## Surfaces

- **One API; every surface is a thin client.** A chat runs the API's own routes. [0012](adr/0012-web-control-panel.md), [0087](adr/0087-a-chat-runs-the-apis-own-routes.md)
- **Every route declares its tool once.** MCP offers a tool by its consequence. [0095](adr/0095-every-route-declares-its-tool-once.md), [0125](adr/0125-mcp-offers-every-tool-a-person-may-call-by-its-consequence.md)
- **Agents connect through OAuth.** [0061](adr/0061-connect-agents-through-oauth.md)
- **The console is bones and skins.** Its grammar is C+A, its surface is direction B. A skin can be switched off, and the terminal skin is off. [0059](adr/0059-separate-the-console-into-bones-and-skins.md), [0072](adr/0072-draw-the-console-in-the-c-a-grammar.md), [0115](adr/0115-the-console-speaks-direction-b-instrument.md), [0106](adr/0106-a-skin-can-be-switched-off.md)
- **Every word comes from one message catalogue.** [0098](adr/0098-the-console-speaks-from-one-message-catalogue.md)
- **Console commands go through one SSM document and are recorded per identity.** [0063](adr/0063-run-console-commands-through-one-ssm-document.md)
- **The owner's assistant reads as the Owner and proposes every write.** The one-shot log question is retired. [0096](adr/0096-the-assistant-reads-as-the-owner-and-proposes-writes.md), [0110](adr/0110-retire-the-log-question-assistant.md)
- **"Not built yet" and "broken" are different answers on the wire.** [0053](adr/0053-tell-not-built-apart-from-broken.md)
- **Feature flags live in Parameter Store; a Settings page shows them.** [0107](adr/0107-feature-flags-in-parameter-store.md), [0127](adr/0127-a-settings-page-holds-appearance-and-the-feature-flags.md)
- **Notifications are modules: topics, sources and channels.** Record status: Proposed; the router is built. [0113](adr/0113-notifications-are-modules-topics-sources-and-channels.md)
- **Email is optional and provider-neutral.** [0020](adr/0020-email-channel.md)

## Operations

- **Production is deployed from reviewed pull requests through OIDC roles.** The identities are applied behind owner gates. [0043](adr/0043-deploy-production-from-reviewed-pull-requests.md), [0044](adr/0044-apply-github-identities-behind-an-owner-gate.md), [0117](adr/0117-the-identity-admin-is-applied-behind-its-own-gate.md)
- **An install needs only an AWS account and CloudShell.** [0112](adr/0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md)
- **A Lambda entry is its composition root; the access table is a port.** [0091](adr/0091-the-access-table-is-a-port.md), [0092](adr/0092-a-lambda-entry-is-its-composition-root.md)
- **Per-host Prometheus and Grafana; CloudWatch alarms and a budget that outlive hosts.** The observability tier holds no socket a game can reach. [0015](adr/0015-observability-and-alerting.md), [0121](adr/0121-the-observability-tier-holds-no-socket-a-game-can-reach.md), [0123](adr/0123-prometheus-reads-only-the-container-list.md)
- **This month's spend is on the root Home for a holder of `cost.read`.** [0124](adr/0124-the-root-home-shows-this-months-spend-to-holders-of-cost-read.md)
- **A person arranges the root Home's cards on a tiling** (bands, columns, stacked cards; no holes, no overlaps), kept in the browser. [0128](adr/0128-a-person-arranges-the-home-cards.md)

## Proposed, not built

Update proposals [0028](adr/0028-update-proposals.md) and preview environments [0029](adr/0029-preview-environments.md); a public pack site [0013](adr/0013-modpack-distribution.md); Discord [0016](adr/0016-chat-integrations.md); a Minecraft
account as a linked identity [0022](adr/0022-minecraft-account-as-linked-identity.md); a session restart that keeps the host [0051](adr/0051-restart-a-session-without-releasing-the-host.md); spaces in an AWS account a group
brings [0070](adr/0070-give-each-group-a-space-in-an-aws-account-it-brings.md); SPT as a game [0041](adr/0041-evaluate-spt-profile-backed-adapter.md); a local control plane [0031](adr/0031-first-class-local-control-plane.md).

## Replaced or turned down

| Record | Was | Now |
| --- | --- | --- |
| [0004](adr/0004-ec2-spot-for-the-game-server.md) | The game server on EC2 Spot | Superseded by [0032](adr/0032-on-demand-single-instance.md); Spot returned in another shape in [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md) |
| [0009](adr/0009-s3-as-mod-source-of-truth.md) | S3 holds releases; promotion deploys | Superseded by [0030](adr/0030-desired-and-active-release.md) |
| [0017](adr/0017-stable-server-address.md) | A stable hostname in Route 53 | Superseded by [0024](adr/0024-connectivity-modes.md) |
| [0018](adr/0018-identity-and-sign-in.md), [0021](adr/0021-sign-in-from-linked-chat-account.md), [0035](adr/0035-bootstrap-first-owner.md) | Cognito, chat sign-in and a Google-first Owner | Superseded by [0037](adr/0037-telegram-only-browser-identity.md) |
| [0037](adr/0037-telegram-only-browser-identity.md) | Telegram as the only browser identity | Superseded by [0045](adr/0045-provider-neutral-login-sessions.md) |
| [0019](adr/0019-account-linking.md) | Linking chat accounts with a one-time code | Superseded by [0057](adr/0057-link-login-providers-through-the-current-identity.md) |
| [0039](adr/0039-git-presets-instantiate-world-generations.md) | Git presets create world generations | Superseded by [0040](adr/0040-reusable-presets-and-world-wipes.md) |
| [0060](adr/0060-expose-control-plane-through-a-local-mcp-adapter.md) | A local MCP adapter first | Superseded by [0061](adr/0061-connect-agents-through-oauth.md) |
| [0026](adr/0026-tiered-backups.md) | Tiered backups | Rejected on measurement |
| [0027](adr/0027-spot-request-shape.md) | A diversified Spot fleet per session | Deferred; amended by [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md) |
| [0023](adr/0023-multiple-worlds.md) | Several worlds, one active at a time | Still marked Accepted; [0054](adr/0054-place-a-session-on-a-host-with-room.md) and [0062](adr/0062-give-each-fleet-world-a-session-record-of-its-own.md) let several run at once |
| [0032](adr/0032-on-demand-single-instance.md) | One on-demand instance | Still marked Accepted; [0054](adr/0054-place-a-session-on-a-host-with-room.md) launches hosts per session and [0102](adr/0102-spot-for-cold-launched-hosts-with-a-session-volume.md) adds Spot |
| [0094](adr/0094-read-a-world-log-and-ask-a-model-about-it.md) | Ask a model about a world's log | The one-shot question is retired by [0110](adr/0110-retire-the-log-question-assistant.md) |
