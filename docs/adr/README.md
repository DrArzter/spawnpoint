# Architecture decision records

One file per decision. Numbered. The decision of an accepted ADR does not change: to change a decision, write a new ADR and mark
the old one **Superseded by ADR-XXXX**. An accepted ADR may take a dated `Amended on` line or an `Amended by` link, and its
status line says what is built. Never rewrite the decision in place.

Format and rationale: [ADR-0001](0001-record-architecture-decisions.md).
Template: [0000-template.md](0000-template.md).

## Measurements do not live in ADRs

Learned the expensive way from [ADR-0004](0004-ec2-spot-for-the-game-server.md), which took eight rounds of edits
before it had to be superseded. The rule above protected its *decision* and said nothing about everything else, so
every new number — the instance price, the memory reading, the settled architecture — landed in its open questions
until the file could no longer be read as a decision at all.

So: **an ADR records what was decided and why. It cites the numbers, it does not carry them.** The numbers belong in
[docs/measurements.md](../measurements.md), [docs/costs.md](../costs.md) and [docs/runbook.md](../runbook.md), which
are allowed to change without anybody's permission.

Two signs an ADR is going stale rather than being maintained: an *Open questions* section longer than the decision,
and a warning banner explaining that the title is no longer true. Both mean it is time to supersede it.

**Close a record when the decision is made.** A `Proposed` ADR is legitimately editable, which is why a decision left
at `Proposed` after it is already being built on keeps attracting revisions — [ADR-0024](0024-connectivity-modes.md)
collected eleven before it was accepted.

## Start here — most of this is not blocking

Eighty-six records is a wall, and a wall is not a plan. Read the two or three that cover what you are building now.

| To do this | You need |
| --- | --- |
| ~~Session zero and M0~~ | **Done.** [docs/aws-m0-command-log.md](../aws-m0-command-log.md) records what was actually run |
| ~~M1~~ | **Done.** [0011](0011-terraform-for-infrastructure.md), [0010](0010-world-persistence-and-backups.md), [0007](0007-ssm-instead-of-ssh.md) |
| ~~M2~~ | **Done**, and re-based on Lifecycle V2 on 2026-09-11 — [docs/lifecycle-v2-rollout.md](../lifecycle-v2-rollout.md). The decisions: [0006](0006-on-demand-start-and-idle-shutdown.md), [0025](0025-step-functions-for-long-operations.md), [0032](0032-on-demand-single-instance.md) |
| M3 — releases and the pipeline | [0008](0008-versioned-mod-releases.md), [0030](0030-desired-and-active-release.md), [0042](0042-preset-scoped-release-identity.md); then [0028](0028-update-proposals.md) and [0029](0029-preview-environments.md), still proposed |
| M4 — surfaces and identity | Built on [0045](0045-provider-neutral-login-sessions.md), [0055](0055-sign-in-with-email-and-password-by-default.md), [0036](0036-observed-visitors-and-owner-approved-access.md) and [0012](0012-web-control-panel.md); [0016](0016-chat-integrations.md) stays open for Discord |
| Worlds, wipes, presets and games | [0040](0040-reusable-presets-and-world-wipes.md), [0097](0097-every-world-is-a-record-in-the-registry.md), [0034](0034-per-game-adapter.md), [0033](0033-connectivity-as-a-strategy.md) |
| Fleet hosts, placement and several worlds at once | [0048](0048-one-instance-per-active-world.md), [0054](0054-place-a-session-on-a-host-with-room.md), [0062](0062-give-each-fleet-world-a-session-record-of-its-own.md), [0100](0100-delete-a-persistent-host-from-the-panel.md) |
| Release storage by content | [0080](0080-store-release-files-by-content.md) |
| The web console and its skins | [0059](0059-separate-the-console-into-bones-and-skins.md), [0072](0072-draw-the-console-in-the-c-a-grammar.md), [0098](0098-the-console-speaks-from-one-message-catalogue.md), [0106](0106-a-skin-can-be-switched-off.md), [0107](0107-feature-flags-in-parameter-store.md) |
| Deploying a change to production | [0043](0043-deploy-production-from-reviewed-pull-requests.md), [0044](0044-apply-github-identities-behind-an-owner-gate.md) |
| Everything else | Later. Read when the milestone arrives |

M0 was built on **mode C**, not the mode A this table used to name: the security group ended up with no inbound rules
at all, and the game is reachable only inside the overlay. Better than planned, and worth recording as the thing that
changed rather than quietly correcting.

**Freeze lifted** on 2026-08-12, when `server/compose.yaml` landed. The rule it leaves behind stands: a decision is
written down when it is about to be implemented, not instead of implementing it. See
[ADR-0001](0001-record-architecture-decisions.md).

## Status values

| Status | Meaning |
| --- | --- |
| Proposed | Written down, not yet committed to. Open questions remain |
| Proposed, deferred | Written down and parked. Nothing is built, and nothing is planned yet |
| Accepted | Decided. Implementation may still be pending. A suffix such as "partly" or "implemented" says what is built |
| Superseded | Replaced by a later ADR, kept for the record |
| Rejected | Considered and turned down. Kept because the reasoning is useful |

## Index

| ADR | Title | Status | Milestone |
| --- | --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted | — |
| [0002](0002-host-on-aws.md) | Host on AWS | Accepted | M0 |
| [0003](0003-build-not-reuse.md) | Build from scratch, rather than reuse an on-demand template | Accepted | — |
| [0004](0004-ec2-spot-for-the-game-server.md) | Run the game server on EC2 Spot | **Superseded** by [0032](0032-on-demand-single-instance.md) | M0 |
| [0005](0005-containerised-game-server.md) | Run the game server in a container | Accepted | M0 |
| [0006](0006-on-demand-start-and-idle-shutdown.md) | Start on demand, stop when idle | Accepted | M2 |
| [0007](0007-ssm-instead-of-ssh.md) | Manage the instance with SSM, not SSH | Accepted | M1 |
| [0008](0008-versioned-mod-releases.md) | A mod set is an immutable, versioned release | Accepted | M3 |
| [0009](0009-s3-as-mod-source-of-truth.md) | S3 holds releases; promotion drives the deployment | Superseded by [0030](0030-desired-and-active-release.md) | M3 |
| [0010](0010-world-persistence-and-backups.md) | World on persistent EBS, backups to S3 | Accepted | M1 |
| [0011](0011-terraform-for-infrastructure.md) | Manage the infrastructure with Terraform | Accepted | M1 |
| [0012](0012-web-control-panel.md) | One control-plane API; the panel is one client | Accepted — implemented, partly: the bot starts the machines itself | M4 |
| [0013](0013-modpack-distribution.md) | Distribute the client pack from S3 and CloudFront | Proposed | M4 |
| [0014](0014-no-kubernetes.md) | Do not use Kubernetes | Accepted | — |
| [0015](0015-observability-and-alerting.md) | Session Grafana/Prometheus; CloudWatch signals and durable alarms | Accepted — partly: no restart-loop or data-volume alarm | M5 |
| [0016](0016-chat-integrations.md) | Discord and Telegram as control and notification surfaces | Proposed — Telegram deployed, Discord untried | M4 |
| [0017](0017-stable-server-address.md) | Stable hostname in Route 53, not an Elastic IP | Superseded by [0024](0024-connectivity-modes.md) | M2 |
| [0018](0018-identity-and-sign-in.md) | Cognito broker; panel sign-in with Google | Superseded by [0037](0037-telegram-only-browser-identity.md) | M4 |
| [0019](0019-account-linking.md) | Link chat accounts with a one-time code | **Superseded** by [0057](0057-link-login-providers-through-the-current-identity.md) | M4 |
| [0020](0020-email-channel.md) | SNS for out-of-band alerts; provider-neutral transactional email | Accepted — amended 2026-11-23: SES is the default adapter when a sender is set | M5 |
| [0021](0021-sign-in-from-linked-chat-account.md) | Chat sign-in, but only into an already linked account | Superseded by [0037](0037-telegram-only-browser-identity.md) | M4 |
| [0022](0022-minecraft-account-as-linked-identity.md) | Minecraft account is a linked identity; whitelist derived; `online-mode=false` | Proposed | M4 |
| [0023](0023-multiple-worlds.md) | Several worlds, one active at a time | Accepted | M6 |
| [0024](0024-connectivity-modes.md) | Connectivity is pluggable: raw address, DNS, or overlay | Accepted — **ZeroTier** | M2 |
| [0025](0025-step-functions-for-long-operations.md) | Step Functions for long operations; Lambda for the rest | Accepted | M2 |
| [0026](0026-tiered-backups.md) | Tiered backups: incremental snapshots, infrequent archives | **Rejected** on measurement; kept for its threshold | M1 |
| [0027](0027-spot-request-shape.md) | Diversified Spot fleet per session; stop-on-interruption | **Proposed, deferred** — on-demand first; amended by [0102](0102-spot-for-cold-launched-hosts-with-a-session-volume.md) | later |
| [0028](0028-update-proposals.md) | Mod updates as proposals: resolve, diff, approve, promote | Proposed | M3 |
| [0029](0029-preview-environments.md) | Every proposal is tested in a throwaway preview environment | Proposed | M3 |
| [0030](0030-desired-and-active-release.md) | Separate desired release from confirmed active release | Accepted — amended 2026-11-22 | M3 |
| [0031](0031-first-class-local-control-plane.md) | First-class local control plane with shared ASL, Lambda and host contracts | Proposed, deferred — nothing built | M1–M5 |
| [0032](0032-on-demand-single-instance.md) | Run the game server on one on-demand EC2 instance | Accepted, supersedes [0004](0004-ec2-spot-for-the-game-server.md) | M0 |
| [0033](0033-connectivity-as-a-strategy.md) | Connectivity is a strategy behind one interface, constrained by the game's auth model | Accepted, amends [0024](0024-connectivity-modes.md) | M2 |
| [0034](0034-per-game-adapter.md) | A game is a module: data plus functions, minecraft the byte-identical default | Accepted | cross-cutting |
| [0035](0035-bootstrap-first-owner.md) | Bootstrap the first Owner through one verified Google identity | Superseded by [0037](0037-telegram-only-browser-identity.md) | M4 |
| [0036](0036-observed-visitors-and-owner-approved-access.md) | Observe visitors, but let an Owner grant access | Accepted, amended by [0050](0050-default-role-on-sign-in-and-elevation-requests.md) | M4 |
| [0037](0037-telegram-only-browser-identity.md) | Telegram-only browser identity through signed Widget and Mini App payloads | **Superseded** by [0045](0045-provider-neutral-login-sessions.md) | M4 |
| [0038](0038-invitation-delivery-claim.md) | Claim an invitation once before Telegram delivery | Accepted | M4 |
| [0039](0039-git-presets-instantiate-world-generations.md) | Git presets instantiate recoverable world generations | **Superseded** by [0040](0040-reusable-presets-and-world-wipes.md) | cross-cutting |
| [0040](0040-reusable-presets-and-world-wipes.md) | Reusable presets create worlds whose wipes own release state | Accepted | cross-cutting |
| [0041](0041-evaluate-spt-profile-backed-adapter.md) | Evaluate SPT as a profile-backed adapter without distributing EFT | Proposed | later |
| [0042](0042-preset-scoped-release-identity.md) | Release identity and storage are scoped by preset | Accepted — amended 2026-11-22: a preset keeps its release history | cross-cutting |
| [0043](0043-deploy-production-from-reviewed-pull-requests.md) | Deploy production from reviewed pull requests through OIDC roles | Accepted, amended by [0044](0044-apply-github-identities-behind-an-owner-gate.md) | cross-cutting |
| [0044](0044-apply-github-identities-behind-an-owner-gate.md) | Apply the GitHub identities from the pipeline, behind an owner gate | Accepted | cross-cutting |
| [0045](0045-provider-neutral-login-sessions.md) | Keep login sessions independent of identity providers | Accepted | M4 |
| [0046](0046-keep-dynamodb-until-relational-needs-arrive.md) | Keep DynamoDB until relational needs arrive | Accepted | cross-cutting |
| [0047](0047-normalize-preset-sources-before-building.md) | Normalize preset sources before building | Accepted | cross-cutting |
| [0048](0048-one-instance-per-active-world.md) | One instance per active world, created for the session | Accepted, amended by [0054](0054-place-a-session-on-a-host-with-room.md) | M6 |
| [0049](0049-project-control-plane-events-into-dynamodb.md) | Project control-plane events into DynamoDB for user-facing surfaces | Accepted | cross-cutting |
| [0050](0050-default-role-on-sign-in-and-elevation-requests.md) | Join as Viewer through any login provider, and ask for more | Accepted in part — invitations implemented; elevation requests and blocking not built | M4 |
| [0051](0051-restart-a-session-without-releasing-the-host.md) | Restart a session without releasing the host | Proposed | M4 |
| [0052](0052-keep-a-release-while-a-generation-names-it.md) | Keep a release while a generation names it, and check before restoring | Accepted — restore guard implemented; cleanup rule retained; amended 2026-11-22: a backup is paired with its release | M4 |
| [0053](0053-tell-not-built-apart-from-broken.md) | Tell "not built yet" apart from "broken", in the transport | Accepted — implemented | M4 |
| [0054](0054-place-a-session-on-a-host-with-room.md) | Place a session on a host with room, or launch one that fits | Accepted — in production since 2026-09-22; a stopped warm host is kept fourteen days | M6 |
| [0055](0055-sign-in-with-email-and-password-by-default.md) | Sign in with email and password by default, and with a provider as an alternative | Accepted — implemented | M4 |
| [0056](0056-verify-and-link-password-credentials.md) | Verify and link password credentials without making a provider primary | Accepted — implemented; amends [0055](0055-sign-in-with-email-and-password-by-default.md) | M4 |
| [0057](0057-link-login-providers-through-the-current-identity.md) | Link login providers through the current Identity | Accepted — implemented | M4 |
| [0058](0058-sign-in-with-google.md) | Sign in with Google as one more proof-based provider, off until configured | Accepted — implemented | M4 |
| [0059](0059-separate-the-console-into-bones-and-skins.md) | Separate the console into bones and skins, and hold every skin to one contract | Accepted — implemented | M4 |
| [0060](0060-expose-control-plane-through-a-local-mcp-adapter.md) | Expose the control plane through a local MCP adapter first | Superseded by [0061](0061-connect-agents-through-oauth.md) | M4 |
| [0061](0061-connect-agents-through-oauth.md) | Connect agents through OAuth | Accepted — implemented | M4 |
| [0062](0062-give-each-fleet-world-a-session-record-of-its-own.md) | Give each fleet world a session record of its own | Accepted — implemented | M6 |
| [0063](0063-run-console-commands-through-one-ssm-document.md) | Run console commands through one SSM document, recorded per identity | Accepted — implemented | M4 |
| [0064](0064-let-a-world-carry-game-settings.md) | Let a world carry game settings, applied at its next start | Accepted — implemented | M6 |
| [0065](0065-hand-out-world-files-as-short-lived-links.md) | Hand out a world's archives and its release's mods as short-lived links | Accepted — implemented | M6 |
| [0066](0066-keep-a-world-whitelist-on-its-record.md) | Keep a world's whitelist on its record | Accepted — implemented | M6 |
| [0067](0067-bring-a-host-checkout-to-the-deployed-commit-at-session-start.md) | Bring a host's checkout to the deployed commit when a session starts | Accepted — implemented | M6 |
| [0068](0068-normalize-upstream-modpacks-into-releases.md) | Normalize upstream modpacks into releases | Accepted — implemented | M3 |
| [0069](0069-give-players-a-mod-set-of-their-own.md) | Give a preset's players a mod set of their own | Accepted — implemented | M6 |
| [0070](0070-give-each-group-a-space-in-an-aws-account-it-brings.md) | Give each group a space, and run its game hosts in an AWS account it brings | Proposed | M7 |
| [0071](0071-delete-an-identity-and-everything-that-names-it.md) | Delete an Identity and every record that names it | Accepted — implemented | M4 |
| [0072](0072-draw-the-console-in-the-c-a-grammar.md) | Draw the console in the C+A grammar | Accepted — implemented | M4 |
| [0073](0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md) | A stop succeeds only when the world's archive is verified on its host | Accepted — implemented | M4 |
| [0074](0074-eggs-are-a-reference-not-a-runtime.md) | Eggs are a reference, not a runtime | Accepted | — |
| [0075](0075-a2s-as-a-probe-transport.md) | A2S as a probe transport | Accepted — implemented for Valheim; two host tests open | — |
| [0076](0076-http-and-telnet-probe-transports.md) | HTTP and telnet probe transports | Accepted — HTTP implemented for Palworld; telnet not built | — |
| [0077](0077-pin-extra-mods-on-top-of-an-upstream-modpack.md) | Pin extra mods on top of an upstream modpack | Accepted — minimum version implemented | M6 |
| [0078](0078-promote-a-fleet-world-from-the-panel.md) | Promote a fleet world from the panel and keep its save | Accepted — implemented for fleet worlds | M4 |
| [0079](0079-pin-an-addon-to-a-github-release-asset.md) | Pin an addon to a GitHub release asset | Accepted — builder side implemented | M6 |
| [0080](0080-store-release-files-by-content.md) | Store release files by content, and free them only when no release names them | Proposed — readers, infrastructure, reconciler, retirement and sweep (dry run) built; writer off | M6 |
| [0081](0081-a-stop-may-disconnect-players.md) | A stop may disconnect players, for a holder of session.stop.force | Accepted | M6 |
| [0082](0082-host-steps-run-through-ssm-documents.md) | The V1 machines are the V2 host step, and host input goes through SSM documents | Accepted | M6 |
| [0083](0083-panel-roles-are-owner-defined-data.md) | Panel roles are owner-defined data | Accepted | M6 |
| [0084](0084-an-identity-owns-its-avatar.md) | An identity owns its avatar | Accepted | M6 |
| [0085](0085-a-persistent-host-serves-public-worlds-too.md) | A persistent host serves public worlds too | Accepted | M6 |
| [0086](0086-a-stopped-worlds-name-points-at-a-parked-address.md) | A stopped world's DNS name points at a parked address | Accepted | M6 |
| [0087](0087-a-chat-runs-the-apis-own-routes.md) | A chat runs the API's own routes | Accepted | M6 |
| [0088](0088-a-game-declares-its-facts-once.md) | A game declares its facts once | Accepted | M6 |
| [0089](0089-a-record-that-names-no-game-belongs-to-the-legacy-module.md) | A record that names no game belongs to the legacy module | Accepted | M6 |
| [0090](0090-game-rules-live-in-the-module.md) | Game rules live in the module | Accepted | M6 |
| [0091](0091-the-access-table-is-a-port.md) | The access table is a port | Accepted | M6 |
| [0092](0092-a-lambda-entry-is-its-composition-root.md) | A Lambda entry is its composition root | Accepted | M6 |
| [0093](0093-a-world-keeps-its-own-config-files.md) | A world keeps its own config files | Accepted | M6 |
| [0094](0094-read-a-world-log-and-ask-a-model-about-it.md) | Read a world's log, and ask a model about it | Accepted | M6 |
| [0095](0095-every-route-declares-its-tool-once.md) | Every route declares its tool once | Accepted | M6 |
| [0096](0096-the-assistant-reads-as-the-owner-and-proposes-writes.md) | The assistant reads as the Owner and proposes every write | Accepted | M6 |
| [0097](0097-every-world-is-a-record-in-the-registry.md) | Every world is a record in the registry | Accepted | M6 |
| [0098](0098-the-console-speaks-from-one-message-catalogue.md) | The console speaks from one message catalogue | Accepted — implemented | M6 |
| [0099](0099-agpl-licence-with-a-contributor-agreement.md) | AGPL-3.0, with a contributor licence agreement | Accepted | M6 |
| [0100](0100-delete-a-persistent-host-from-the-panel.md) | Delete a persistent host from the panel | Accepted | M6 |
| [0101](0101-dynamodb-tables-use-the-aws-owned-key.md) | DynamoDB tables use the AWS owned key | Accepted | M6 |
| [0102](0102-spot-for-cold-launched-hosts-with-a-session-volume.md) | Spot for cold launched hosts, with a session volume | Proposed | M6 |
| [0103](0103-one-interruption-pipeline-for-every-game.md) | One interruption pipeline for every game | Accepted | M6 |
| [0104](0104-the-tables-send-the-panels-reload-message.md) | The tables send the panel's reload message | Accepted | M6 |
| [0105](0105-every-operation-writes-its-own-record.md) | Every operation writes its own record | Accepted | M6 |
| [0106](0106-a-skin-can-be-switched-off.md) | A skin can be switched off, and the terminal skin is off | Accepted | M6 |
| [0107](0107-feature-flags-in-parameter-store.md) | Feature flags in Parameter Store | Accepted | M6 |
| [0108](0108-a-game-declares-what-its-launch-needs.md) | A game declares what its launch needs | Accepted | M6 |
| [0109](0109-a-game-is-offered-once-it-has-run-here.md) | A game is offered once it has run here | Accepted | M6 |
| [0110](0110-retire-the-log-question-assistant.md) | Retire the log-question assistant | Accepted | M6 |
| [0111](0111-a-failed-stop-says-so-and-a-verified-stop-does-not-wait-for-ec2.md) | A failed stop says so, and a verified stop does not wait for EC2 | Accepted, implemented | M6 |
| [0112](0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md) | Install from AWS CloudShell with nothing but an AWS account | Accepted | M6 |
| [0113](0113-notifications-are-modules-topics-sources-and-channels.md) | Notifications are modules: topics, sources and channels | Proposed | M6 |
| [0115](0115-the-console-speaks-direction-b-instrument.md) | The console speaks direction B (Instrument) | Accepted | M6 |
| [0116](0116-a-preset-is-a-shared-envelope-and-a-game-spec.md) | A preset is a shared envelope and a game's own spec | Accepted | M6 |
| [0117](0117-the-identity-admin-is-applied-behind-its-own-gate.md) | The identity-admin role is applied behind its own owner gate | Accepted | M6 |
| [0118](0118-a-preset-picks-its-mods-from-a-source-its-game-names.md) | A preset picks its mods from a source its game names | Proposed | M6 |
| [0119](0119-a-deleted-preset-leaves-its-worlds-and-frees-the-releases-no-one-holds.md) | A deleted preset leaves its worlds and frees the releases no one holds | Proposed | M6 |
| [0120](0120-a-game-container-keeps-only-the-powers-its-start-needs.md) | A game container keeps only the powers its start needs | Accepted | M6 |
| [0121](0121-the-observability-tier-holds-no-socket-a-game-can-reach.md) | The observability tier holds no socket a game can reach | Accepted | M6 |
| [0122](0122-root-in-a-container-is-nobody-on-the-host.md) | Root in a container is nobody on the host | Accepted | M6 |
| [0123](0123-prometheus-reads-only-the-container-list.md) | Prometheus reads only the container list | Accepted | M6 |
| [0124](0124-the-root-home-shows-this-months-spend-to-holders-of-cost-read.md) | The root Home shows this month's spend to holders of `cost.read` | Accepted | M6 |
| [0125](0125-mcp-offers-every-tool-a-person-may-call-by-its-consequence.md) | MCP offers every tool a person may call, by its consequence | Accepted | M6 |
| [0126](0126-operate-a-host-from-the-panel-through-fixed-actions.md) | Operate a host from the panel through fixed actions | Accepted | M6 |
| [0127](0127-a-settings-page-holds-appearance-and-the-feature-flags.md) | A Settings page holds appearance and the feature flags | Accepted | M6 |

## Decisions still to record

Placeholders, so they are not forgotten. Deliberately unnumbered: a number is assigned when the ADR is
written, so the numbering stays chronological and nothing has to be renumbered when plans change.

- ~~**CI for infrastructure.**~~ Recorded as [ADR-0043](0043-deploy-production-from-reviewed-pull-requests.md) on
  2026-09-12. The credential-free half landed on 2026-08-31 — `check.yml` runs `scripts/check.sh` with `contents: read`
  and a hygiene check keeps it that way. The half with an identity attached landed on 2026-09-12: a pull request
  receives a read-only production plan through an owner-gated OIDC role, and a passing `Check` on `main` deploys the
  changed units through a separate deploy role that refuses deletes and replacements.
- **In-game verification of a Minecraft binding.** Only if a real conflict occurs, or when in-game events start
  naming people. Deferred deliberately in [ADR-0022](0022-minecraft-account-as-linked-identity.md).
- **Cost guardrail response.** Leaning answered by [docs/costs.md](../costs.md): **act, not merely notify.** A Budgets
  action that stops instances and denies expensive APIs, because against an egress or loop runaway a notification
  arrives after the money is spent. Needs the current Budgets action capabilities verified before it becomes an ADR.
- ~~**Retiring a world.**~~ Answered by [ADR-0040](0040-reusable-presets-and-world-wipes.md): archiving keeps the
  record and every backup; purging an archived world removes all of it behind a typed confirmation, permanently.
- ~~**Concurrent worlds on separate hosts.**~~ Recorded as [ADR-0048](0048-one-instance-per-active-world.md) on
  2026-09-14: one instance per active world, created for the session and terminated with it, world data restored from
  S3 rather than held on a per-world volume, and the address supplied per world by the strategy of
  [ADR-0033](0033-connectivity-as-a-strategy.md), which is what lifts the overlay's ten-device ceiling. Capacity stays
  data, so no placement algorithm is written. **The same-host variant stays open**, and remains the cheaper bill and
  the deeper change; ADR-0048 carries forward the two obstacles that were about to be rediscovered, the RCON port both
  Factorio and Project Zomboid bind today and the `SRV` asymmetry between the games. It also widens ADR-0006's recorded
  waiting budget from three minutes to ten, on the owner's ruling that a group will wait if waiting is what keeps the
  bill at nothing, and makes an always-ready world a per-world policy with its cost attached. One correction to what this
  placeholder claimed: the catalog carries a per-world `connectivity`, not a per-world `host`, so that seam is not cut
  yet.
  **The same-host variant is now recorded** as [ADR-0054](0054-place-a-session-on-a-host-with-room.md) on 2026-09-17:
  a start places its session on the ready host that leaves the least room, and launches a host that fits
  when none has; a world declares a footprint that becomes its container's hard limit; a slot per reservation is the
  port allocator; the stop becomes two decisions, the session's and the host's, with a grace period between them.
  ADR-0048's S3 home, waiting budget, `cold`/`warm` policy and verified-archive gate all carry over. The domain module
  and its tests landed with the ADR; the rollout is in [docs/capacity-allocation-rollout.md](../capacity-allocation-rollout.md).
- **Distribution model, if this is ever handed to other people.** Install answered by [ADR-0112](0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md): CloudShell joins the browser sign-in and the clone. Recorded as [ADR-0070](0070-give-each-group-a-space-in-an-aws-account-it-brings.md) (Proposed). The note below is the reasoning that led to it. "Clone the repo, authorise a browser, one command,
  a server in minutes" mixes two incompatible shapes: repo-clone needs credentials on the operator's own machine
  (`aws sso login` or a profile), while browser-authorise is the console / CloudFormation "Launch Stack" model. A
  hosted broker would unify them but reintroduces an always-on service and makes the author hold other people's AWS
  access — the operator line this project keeps declining to cross. The safe shape runs entirely in the operator's own
  account with the author never holding their credentials. Decide before the first outside user, not after.
