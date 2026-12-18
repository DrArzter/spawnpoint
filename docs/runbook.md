# Runbook

**Work in progress.** Everything up to fleet placement is live; procedures still marked `TODO` are the few that have
not been needed yet, and each carries the date it was last actually run.

Fill each section in the milestone that builds it, and record the date each procedure was last actually
performed. A procedure nobody has run is a guess.

| Procedure | Owner | Last performed |
| --- | --- | --- |
| Start the server | Any player | 2026-08-26 — active release 1.1 reconciled, Minecraft healthy in 96 seconds, private address returned and session watchdog launched |
| Stop the server | Owner | 2026-08-26 — watchdog observed three empty checks, then the verified stop flushed, archived, uploaded and checked the world before stopping EC2 |
| Promote a release | Owner | 2026-08-26 — release 1.1 reconciled, passed Minecraft health, committed active, produced a verified backup and returned EC2 to stopped |
| Adopt the existing world | Owner | 2026-08-26 — verified all 111 installed JARs against immutable release 1.0, then atomically created desired=active=1.0 without starting Minecraft |
| Roll back a release | Owner | — |
| Restore the world | Owner | 2026-08-13 — the Terraform M1 host downloaded the verified S3 archive with its instance role, restored it onto a new EBS, reconciled release 1.0 and accepted a player in the recovered world |
| Recover from a lost instance | Owner | — |
| Bootstrap Terraform state | Owner | 2026-08-13 — bucket created by saved plan, controls verified through S3 API, native lock exercised, final drift check clean |
| Tear down and rebuild | Owner | — |
| Monthly cost check | Owner | — |

## Reference

Fill in at M1 and keep current. This block is what somebody needs when something is broken.

| Item | Value |
| --- | --- |
| AWS account | Resolve with `aws sts get-caller-identity`; do not hard-code it |
| Region | `eu-central-1` — see [ADR-0002](adr/0002-host-on-aws.md) |
| Terraform state bucket | `spawnpoint-tfstate-${ACCOUNT_ID}` |
| Server hostname | TODO |
| Instance ID / tag | `i-09c9b5069308ac372` / `spawnpoint-game-host` (Terraform M1) |
| Data volume ID | `vol-01bcd86ae27b55682`, encrypted 20 GiB gp3, `DeleteOnTermination=false`, `eu-central-1a` |
| Release bucket | `spawnpoint-releases-${ACCOUNT_ID}` |
| Backup bucket | `spawnpoint-backups-${ACCOUNT_ID}` |
| Mini App | `https://${SPAWNPOINT_DOMAIN}/`, from the repository variable of that name; private origin `spawnpoint-web-${ACCOUNT_ID}` |
| Panel URL | Grafana at `http://172.29.23.24:3000` inside ZeroTier |
| Container image | `itzg/minecraft-server` pinned by digest in `server/compose.yaml`, never `latest`. The digest must be a **java17** one: 1.20.1 wants Java 17, and on a Java 25 image `spark`'s async-profiler segfaults the JVM shortly after the world loads |
| Minecraft and loader version | Minecraft 1.20.1, Forge, immutable release `1.0` with 111 JARs |
| World ids | The catalogue worlds `world` (Minecraft, profile `main`) and `vanilla`, from `server/worlds/catalog.json`. These two run only on the configured host, and only they are valid for `--world` in the workstation scripts. Every other world is a world record that someone created in the panel (`worlds/<worldId>/world.json` in the releases bucket). An id matches `^[a-z0-9][a-z0-9-]{0,31}$` |
| Addresses | Composed, never configured: the strategy's host part — the overlay address for `zerotier` worlds, the instance's current public IPv4 for `raw` ones — plus the game's own port, which `GAME_CONNECT_PORT` in `server/games/<game>/game.sh` declares (`world` uses 25565). A session in a slot other than zero uses the slot's port window. The start machine carries the host's answer back; a `raw` world has no address between sessions |

## Which path applies

Production runs **fleet placement** (`SPAWNPOINT_PLACEMENT=fleet`, `SPAWNPOINT_LAUNCH=enabled` since 2026-09-22; see
[the rollout](capacity-allocation-rollout.md)). Two kinds of host exist. Use the right path for each.

| | Configured host | Launched (fleet) host |
| --- | --- | --- |
| What it is | The one EC2 instance that Terraform owns (`spawnpoint-game-host`). It has a data volume. It is stopped, never terminated. | An instance that a start launches for a session. It has only a root volume, and a drain terminates it. |
| Worlds | The catalogue worlds `world` and `vanilla` | Every world that someone created in the panel. The world lives in S3 between sessions. |
| Normal start and stop | The panel (start and stop). The bot starts only. | The panel (start and stop). The bot starts only. |
| Workstation scripts | `scripts/start-server.sh`, `scripts/stop-server.sh`, `scripts/status-server.sh`, `scripts/logs.sh`, `scripts/players.sh` | None. Each of these scripts finds only the instance tagged `spawnpoint-game-host`. |
| Machines | `spawnpoint-start-server-v2`, `spawnpoint-stop-server-v2`, `spawnpoint-idle-watchdog-v2` | The same three, and `spawnpoint-drain-host-v2` |
| Connectivity | `zerotier` or `raw` | `raw` or `route53` only. The fleet image has no overlay. |

A start from the panel or the bot goes to `spawnpoint-start-server-v2` with a placement. The start machine then also
starts `spawnpoint-idle-watchdog-v2` for the session. Do not use a workstation script for a world that is not in the
catalogue: it fails with `unknown world`.

## Start the server

**Normal path, every world:** press **Start** in the panel, or send `/server_start` to the bot. Both start
`spawnpoint-start-server-v2`. The API route is `POST /games/{gameId}/worlds/{worldId}/start`.

**A session names its world.** The state machines pass it to the host, so every surface says which world it means.
There is no default in the machines, because a default world is a silent choice of world.

**Configured host only, from an authenticated owner workstation:**

```bash
scripts/start-server.sh --world world
scripts/start-server.sh --world vanilla
```

The script accepts only the world ids in `server/worlds/catalog.json`. Without `--world` it uses `SPAWNPOINT_WORLD`,
and then `world`. It finds the instance tagged `spawnpoint-game-host` and sends no placement, so the session runs on
that host. It follows the execution until a terminal state. Add `--no-follow` to return at once with the execution ARN.

If any start execution is already running, the script prints `result=already_running` and the execution ARN, and
exits. It does not join that execution and it does not start another one.

Break-glass owner path, only when the workflow itself is unavailable:

```bash
aws ec2 start-instances \
  --instance-ids i-09c9b5069308ac372 \
  --profile spawnpoint \
  --region eu-central-1
```

Do not treat EC2 `running` as game readiness. The workflow checks SSM, the connectivity strategy and the game's own
readiness contract before it returns the world's address. The address is the strategy's host part plus that game's
port, read from the host's session summary and never supplied by the caller.

**If the start operation never reaches ready:** inspect its Step Functions execution history. It separates EC2 start,
SSM registration and the host command, so the failed boundary is visible. Recent executions: `scripts/operations.sh`.
See [failure modes](architecture.md#failure-modes).

## Stop the server

**Normal path, every world:** press **Stop** in the panel. The API route is
`POST /games/{gameId}/worlds/{worldId}/stop`, and it starts `spawnpoint-stop-server-v2`. The bot has no stop command.

**Configured host only, from an owner workstation:**

```bash
scripts/stop-server.sh --world world
```

The script asks for confirmation and follows the operation. Use `--no-follow` to return after the execution ARN.
Automation must also pass `--yes`. It reads the active session of the world's game from the lifecycle table
(`spawnpoint-lifecycle-v2`) and stops the configured host's session. It cannot stop a fleet world.

Every stop works the same way. The host refuses to stop while a player is online. With zero players it performs a save
and flush, stops every session container, creates a full archive, uploads it under an immutable checksum-addressed S3
key and verifies the stored metadata. The stop succeeds only when the host reports `result=session_stopped_and_backed_up`
([ADR-0073](adr/0073-a-stop-succeeds-only-when-the-worlds-archive-is-verified-on-its-host.md)). A refusal because
players are online ends the execution as failed, on purpose, and does not raise an alarm. A stop request with
`players: "disconnect"` needs the permission `session.stop.force`.

Never replace this with a direct `aws ec2 stop-instances` or `terminate-instances` during normal operation: that
bypasses the save and backup contract.

### Fleet host left behind after a stop

`spawnpoint-drain-host-v2` waits for the configured grace period, then checks
reservations and headroom before releasing a launched host. A failed drain
execution pages the configured chats. Independently, `spawnpoint-fleet-sweeper`
runs every five minutes: it inspects only EC2 instances tagged
`ManagedBy=spawnpoint-fleet`, restarts an overdue drain through the fenced
workflow if no drain for that host is running, and retries EC2 termination only when the host ledger is already
`terminating` (a state that cannot accept new reservations). It never deletes an
unregistered host or a host that still holds a session. An inconsistent host
causes the `spawnpoint-fleet-sweep-failed` alarm and a message through
`spawnpoint-alert`; its details are in the sweeper's CloudWatch logs.

If alerted, compare the instance's EC2 state with `host#<instance-id>` in the
lifecycle table and the drain execution history. Preserve the available host
logs before any manual termination. Do not stop an instance merely because a
dashboard world says `stopped`: the host may have another reservation.

### Idle watchdog

`spawnpoint-idle-watchdog-v2` is a Standard workflow that `spawnpoint-start-server-v2` starts for every session, on the
configured host and on a launched host. There is one execution per session. Nothing is scheduled between sessions.

The watchdog runs `check-session-activity.sh` on the session's host over SSM every 900 seconds, with the session's own
world and slot. Three consecutive empty readings (about 45 minutes) start the verified stop above. A failed probe never counts
as empty. The hard session cap is 32 checks, which stops the host regardless of the player count. The values come from
`watchdogTiming` in the start input (`scripts/start-server.sh` and `lambdas/src/domain/telegram-bot.ts`).
See [workflows/README.md](../workflows/README.md).

If the watchdog itself fails, its execution failure is the signal. `Spawnpoint.V2WatchdogBlind` means the host was
unobservable and was deliberately left running. Backstops: the `spawnpoint-idle-watchdog-v2-failed` and `-timed-out`
alarms, and, on the configured host only, `spawnpoint-running-hours` (10 consecutive hours). For a launched host the
backstops are the fleet sweeper and the drain alarms (see [When an alarm fires](#when-an-alarm-fires)).

`lambdas/test/idle-watchdog-v2.test.ts` and the Terraform tests in `infra/terraform-operations/tests` check the
definition before it ships.

## Host checkout (ADR-0067)

Before a session starts, a host brings `/srv/spawnpoint/app` to the commit in `/spawnpoint/host/app-commit`, which
every access API apply sets to the deployed commit. It does so only while no game runs on it and no tracked file has a
local change, and it never fails the start. The start command's error output says what it did: `result=updated`,
`result=current`, or `result=kept` with a `reason` (`sessions_running`, `local_changes`, `fetch_failed`, …).

**The configured host needs one last update by hand**, to receive `update-checkout.sh`. Run it while no game runs:

```bash
aws ssm send-command --document-name AWS-RunShellScript --instance-ids <configured-instance-id> \
  --parameters 'commands=["set -euo pipefail","app=/srv/spawnpoint/app","git -c safe.directory=$app -C $app fetch -q --depth 1 origin main","git -c safe.directory=$app -C $app checkout -q --detach FETCH_HEAD","git -c safe.directory=$app -C $app rev-parse HEAD"]' \
  --query Command.CommandId --output text
```

If the answer is that the directory is not a git repository, make it one as a launched host does
(`git init`, then `git remote add origin https://github.com/DrArzter/spawnpoint.git`) and run the command again.
From then on the host updates itself.

## The console (ADR-0063)

A world's Console tab in the panel sends one RCON command to that world through the `spawnpoint-console` SSM document, which
runs `server/scripts/console.sh` and nothing else. Every command is recorded in the access table under
`CONSOLE#<worldId>` with who sent it, the host, the command and up to 4,000 characters of the answer, for ninety days.

**The host needs the script.** A host takes it at its next idle session start (see
[Host checkout](#host-checkout-adr-0067)); until then the panel shows "This host has no console script yet". Check it:

```bash
aws ssm send-command --document-name spawnpoint-console --instance-ids <configured-instance-id> \
  --parameters 'worldId=world,slot=,command=bGlzdA==' --query Command.CommandId --output text
```

`bGlzdA==` is `list`. Read the answer with `aws ssm get-command-invocation --command-id <id> --instance-id <id>`.

**Who ran what.** Read a world's recent commands, newest first:

```bash
aws dynamodb query --table-name spawnpoint-access --key-condition-expression 'pk = :pk' \
  --expression-attribute-values '{":pk":{"S":"CONSOLE#<worldId>"}}' --no-scan-index-forward --max-items 30
```

The console refuses `stop` and `save-off` for Minecraft and `quit` for Factorio and Project Zomboid: those end the game
without the verified backup. Stop a world from its page.

## The whitelist (ADR-0066)

A world created from a preset keeps its whitelist on its record, `worlds/<worldId>/world.json` under `whitelist`, and the
panel edits it in the world's **Whitelist** tab (permission `whitelist.manage`). Every start writes `whitelist.json` from
it; a running world is sent the `spawnpoint-whitelist` SSM document, which writes the file and runs `whitelist reload`.

- **Add players in the tab, not with `whitelist add`.** The server runs offline and keys a player by the UUID it derives
  from the name; `whitelist add` looks the name up online and stores a UUID that player never has.
- **A world that kept no list:** the first name added in the tab replaces the server's own `whitelist.json`. Names a
  person added there by hand must be added in the tab too.
- **The running server did not reload:** the list is written at the next start anyway. Check the host:

```bash
aws ssm send-command --document-name spawnpoint-whitelist --instance-ids <instance-id> \
  --parameters 'worldId=<worldId>,slot=' --query Command.CommandId --output text
```

Exit code 3 means the file is written but the game did not answer; 5, that the world keeps no whitelist on its record;
9, that the host's checkout has no `apply-whitelist.sh` yet; it takes it at its next idle start
([Host checkout](#host-checkout-adr-0067)).

## Game settings (ADR-0064)

A world's game settings are on its record, `worlds/<worldId>/world.json`, under `game_settings`, with who changed them
and when. The panel changes them from the world's overflow, **Game settings**; a running world takes them at its next
start. Read them, or an earlier version, from the versioned bucket:

```bash
aws s3api get-object --bucket <releases-bucket> --key worlds/<worldId>/world.json /dev/stdout | jq .game_settings
aws s3api list-object-versions --bucket <releases-bucket> --prefix worlds/<worldId>/world.json
```

What a game may set is `server/games/<game>/settings.json`. At start the host exports only the settings the world sets;
`warning: ignoring game settings this checkout does not define` in a start's output means the host's checkout is older
than the panel; it updates at its next idle start ([Host checkout](#host-checkout-adr-0067)). A value outside its definition refuses the start, and the
output names the setting.

## Downloads (ADR-0065)

A world's Releases tab lists the server mods of the release its next start uses, each with a download link valid for
fifteen minutes. A backup's menu offers **Download archive** to holders of `backup.download`, which only the Owner role
has; the link is valid for five minutes. Every archive download is recorded first. Read who took which archive:

```bash
aws dynamodb query --table-name spawnpoint-access --key-condition-expression 'pk = :pk' \
  --expression-attribute-values '{":pk":{"S":"DOWNLOAD#<worldId>"}}' --no-scan-index-forward --max-items 30
```

## Content-addressed release storage (ADR-0080)

Deploy order, registering legacy releases, reading the reconciler, retiring a release, the sweep and the measurements are
in [release-storage-runbook.md](release-storage-runbook.md).

## Telegram bot

The first deployment, webhook and acceptance commands are recorded in
[`aws-bot-command-log.md`](aws-bot-command-log.md). That log is history, not the current procedure. It names an SSM
parameter that nothing reads any more.

**On the configured host, starting a world other than the running one is refused.** The host's EC2 state does not say
which world is up, and a second game beside a running one is memory nobody has measured, so a start against a running
configured host answers `host_already_running`. Stop the active world first. Fleet worlds are how two worlds run at
once ([ADR-0062](adr/0062-give-each-fleet-world-a-session-record-of-its-own.md)).

After a successful `Check` run on `main`, the production workflow deploys the React control panel only when its
inputs changed. Its exact infrastructure, manual fallback upload and acceptance commands are recorded in
[`aws-web-command-log.md`](aws-web-command-log.md). The bot offers both
`Open panel` for Telegram's embedded Mini App and `Open panel in browser` as a
normal HTTPS link. Telegram Desktop on
Linux requires WebKitGTK (`webkit2gtk-4.1` on CachyOS/Arch).

The command bot is deployed from the isolated `infra/terraform-bot` root. `/start` only opens its menu;
`/server_start`, `/status`, and `/pack` are the operational M4 commands. One-time setup, in order:

The `/start` message is an HTML card with inline buttons for status, addresses, ZeroTier, pack and server start.
Callback navigation edits that one card instead of appending a new message on every tap. Status has Refresh; every
screen has Back; address and ZeroTier screens have client-side copy buttons. Starting is a two-step action:
the first button or `/server_start` opens a confirmation screen, and only `Yes, start it` invokes Step Functions.
Both slash commands and button callbacks resolve the same Spawnpoint identity and permissions as the panel.

Player onboarding does not require reading this runbook:

- `/network` returns ZeroTier network `b6079f73c6698651`, the ready-to-copy Linux command
  `sudo zerotier-cli join b6079f73c6698651`, the GUI path for Windows/macOS, and reminds the player that the
  owner must authorize the device;
- `/address` returns Minecraft `172.29.23.24:25565` and Grafana `http://172.29.23.24:3000`, explicitly noting that
  both need ZeroTier and the running AWS host;
- `/help` reopens the complete button menu.

1. Create the bot with @BotFather, keep the token.
   Under **Web Login**, set the panel's domain (the repository variable `SPAWNPOINT_DOMAIN`) as its domain. This enables the browser Login Widget;
   Mini App authentication uses the separately signed `initData` Telegram already supplies.
2. Put the bot secrets and notification targets in Parameter Store:

```bash
aws ssm put-parameter --name /spawnpoint/bot/token --type SecureString --value '<botfather token>' --profile spawnpoint --region eu-central-1
aws ssm put-parameter --name /spawnpoint/bot/webhook-secret --type SecureString --value "$(openssl rand -hex 32)" --profile spawnpoint --region eu-central-1
aws ssm put-parameter --name /spawnpoint/bot/chat-ids --type String --value '<group id>,<dm id>,...' --profile spawnpoint --region eu-central-1
```

   A person sends `/start`, signs in to the panel with Telegram and requests access. An Owner approves the observed
   Telegram account and assigns a role; no Parameter Store edit or deploy is involved. To admit a person without
   Telegram, deliberately open a registration window with `password_registration_enabled = true`, let them create
   an email-and-password account on the front door, then set it back to `false`. Closing registration does not stop
   existing password credentials from signing in. The new account lands in the same approval queue
   ([ADR-0055](adr/0055-sign-in-with-email-and-password-by-default.md)); nothing is sent to the address, so treat it
   as a claim. A forgotten password has no reset path yet: delete the `CREDENTIAL#EMAIL#<address>` item from the
   access table, briefly reopen registration, and approve the replacement as a new account.
3. Build and apply: `cd lambdas && npm install && npm run build`, then review a saved plan and apply it in
   `infra/terraform-bot`.
4. Register the webhook, pointing Telegram at the `bot_webhook_url` output with the same secret:

```bash
curl -s "https://api.telegram.org/bot<token>/setWebhook" -d "url=<bot_webhook_url>" -d "secret_token=<webhook-secret value>"
```

The bot works in the group and in direct messages alike — commands answer wherever they were asked, and authorization
is by identity, not by chat. One platform rule to know: **a bot can never write to a person first.** A player
who wants the bot in DMs opens the bot once and presses Start; until then that DM does not exist for the bot. The bot
remembers that direct chat separately, so later commands in a group cannot redirect personal notifications there.
Users choose ordinary server lifecycle notifications in **Access → My notifications**. Negative IDs in the legacy
`chat-ids` parameter remain shared group destinations; positive IDs remain fallback destinations only for operational
and guardrail alerts. Edit the parameter with `put-parameter --overwrite`; it takes effect within a minute. One
unreachable target never blocks the rest.

### Remove a deleted person's chat id

Do this step when you delete a person who used Telegram. The `chat-ids` parameter is set by hand, so no deletion in
the panel or the API changes it. A person's direct chat id is the same number as their Telegram user id.

1. Read the current value:

```bash
aws ssm get-parameter --name /spawnpoint/bot/chat-ids --query Parameter.Value --output text --profile spawnpoint --region eu-central-1
```

2. If the person's Telegram user id is in the list, write the list again without it. Keep every other id and the
   order of the ids:

```bash
aws ssm put-parameter --name /spawnpoint/bot/chat-ids --type String --overwrite --value '<group id>,<other dm id>,...' --profile spawnpoint --region eu-central-1
```

3. Read the value again and make sure that the id is not there. The notifier reads the new value within a minute.

Do not remove a negative id: it is a group, not a person. Do not leave the list empty: the notifier then fails on
every event. If the person's id is the only id, put the owner's id or a group id in its place. The bot and notifier
logs can also hold the id; they expire after 14 days and you cannot delete one person's lines.

Guardrail alerts arrive in the same chat: the notifier is subscribed to `spawnpoint-alert`, so the budget, cost
anomalies and the running-hours alarm all speak Telegram — and email on the same topic remains the out-of-band path
that works even when the notifier does not (ADR-0020). An unrecognised alert format is delivered raw rather than
dropped.

Step Functions publishes every execution's status changes to EventBridge on its own. The `spawnpoint-notifier`
function turns meaningful lifecycle events into messages and resolves personal recipients from DynamoDB subscriptions.
Shared group IDs still receive ordinary start/stop announcements. Promotions, rollbacks, failed starts/stops and
guardrail alerts go to every configured operational target because they are not optional social notifications.
Child executions stay silent by design, so nothing is announced twice. To obtain a group chat ID, add the bot to the
group, send a message and read `chat.id` from `getUpdates` (a negative number for groups).

Acceptance: from an approved Telegram identity, `/start` shows the menu without touching EC2, `/status` answers,
`/server_start` brings the server up — the group sees
"requested" and "ready" arrive on their own — and `/pack` returns a working link whose zip carries INSTALL.txt. From a
non-approved account, only public status and access request work; operational commands are politely denied. Leave, and the watchdog's stop announces itself. That is
M4's done-when.

## The Factorio world

**Built. Not a catalogue world.** `server/worlds/catalog.json` has no world `factorio`, so the workstation scripts refuse
it. Create a Factorio world in the panel from a preset; it runs on a launched host. The host reads the world's game from its
world record (`refresh-world-catalog.sh`) — compose, probe, saves and sentinels all follow from it. First boot generates the map (`GENERATE_NEW_SAVE`), later
boots load the newest save, and the ordinary backup contract archives `saves/`. The game port exists only inside the
overlay; RCON stays host-local, its password read from `games/factorio/data/config/rconpw`. No release pointer means
the vanilla legacy path.

**Who may join.** The world runs a hidden server, which is why it needs no factorio.com account — and the same fact
means it verifies nobody, so its catalog auth is `none` and it depends on the overlay exactly as the Minecraft world
does ([ADR-0033](adr/0033-connectivity-as-a-strategy.md)). Running the visible, credentialed variant is the case for
declaring `auth: game` on that world.

**Mods on the players' side.** Joining normally offers the server's mods; when that does not arrive, or a game cannot
reach the mod portal, `/pack` in the bot serves the release's own zips with the folder to drop them into.

Mods, when wanted, are pinned portal versions: `server/games/factorio/resolvers/factorio-portal.sh <mods.list> <payload>` resolves
`name:version` lines and verifies the portal's own SHA-1 per file. **The list is validated as a set, not as
independent lines**, because the two ways a pack fails belong to the set: a release built for another engine series
(`info_json.factorio_version`) is refused against `RESOLVE_GAME_VERSION` — which a cut through a profile passes
automatically from `factorio_version` — and a required dependency that is not itself pinned is refused by name, as is
a pair of mods whose own metadata says they cannot load together. Optional dependencies (`?`, `(?)`) are the author's
suggestion and are ignored; `base` is the engine, not a mod. Resolution reports `engine_check=<series>` or
`engine_check=skipped`, so a run without a target says so instead of staying quiet. **Credentials are a cut-time concern only** —
`FACTORIO_USERNAME` and `FACTORIO_TOKEN` from factorio.com/profile are needed to download mods, never to run the
server: hidden servers skip matchmaking auth entirely. Cut with `RELEASE_GAME=factorio` through the ordinary
build-manifest/upload path; `mod-list.json` is generated on the host at session start from the reconciled directory,
so it never travels in a payload.

### Presets are authored in Git

The panel is deliberately read-only for release authoring. A preset is changed in its game's configuration repository;
the validated Git revision is built into an immutable release and published to the preset catalog. The panel then
discovers it through the control plane. Operator scripts for importing an existing world or backfilling an old client
pack remain recovery tools, not a way to define a preset.

### The client pack

Players get it from either surface: **Download** beside the active release on the world's Releases tab in the panel, or `/pack`
in the bot. Both presign `releases/<game>/<preset>/<release>/client.zip` for one hour, and both prefer the **active** release over a desired
one — a desired release has not been through a start, so its pack would fit a world nobody is playing yet.

The panel route needs no new permission: `connection.read` covers it, on the reasoning that whoever may learn where
to connect may have the files needed to connect. The link is opened and never stored, since it expires.

`/pack` presigns the active preset-scoped `client.zip` for one hour. The pack is published by
`server/scripts/upload-release.sh`, which every publisher goes through — the workstation cut, the CodeBuild builder
and an import — so a release published from now on has one. Releases 1.0 and 1.1 were published before that was
true, and the bot answers `no published pack yet` for them until the gap is filled:

```bash
scripts/publish-pack.sh minecraft main 1.1
```

It downloads the release's verified payload and republishes it; the manifest gate refuses to change an existing
release, so the only new object is the pack. Only games whose clients need local mods get a pack at all — a Factorio
client syncs the server's mods itself, and publication reports `pack=not_applicable`.

### Cutting a release through AWS

The authoring repository is a **required input**, not a default. With one repository per game, a default would be a
silent choice of game — and the profile it resolved might exist in both. The state machine refuses a request without
`configRepositoryUrl`, the CodeBuild project carries `REQUIRED_BY_CALLER`, and the builder's allow-list still decides
which URLs are acceptable at all.

That makes the rollout order matter, because the Action lives in each authoring repository:

1. **First** update each repository's `build-release.yml` to send `configRepositoryUrl` in the execution input. An
   extra field is harmless to the machine that ignores it, so this is safe to land before anything is applied.
2. **Then** merge the Terraform change. The pipeline applies `infra/terraform-operations` (the state machine) and
   `infra/terraform-releases` (the project environment); see [Apply by pipeline](#apply-by-pipeline). Applying before
   step 1 breaks release builds until the Actions are updated.

The Factorio repository's Action is already written this way. A Factorio cut additionally needs portal credentials at
cut time (`FACTORIO_USERNAME`, `FACTORIO_TOKEN`); the wiring for those is the next slice and is not deployed yet.

## Project Zomboid world

**Not a catalogue world.** `server/worlds/catalog.json` has no world `zomboid`. Create a Project Zomboid world in the panel
from a preset. The dedicated server installs with an anonymous Steam login and downloads its own Workshop items,
so neither the host nor this project needs a Steam account; the people joining need to own the game. Its profile
lives in [`my-docker-zomboid-server-config`](https://github.com/DrArzter/my-docker-zomboid-server-config), pinned per
world in the catalog.

Two operator secrets must exist before the first session, because this image takes them from the environment rather
than generating them: `ZOMBOID_RCON_PASSWORD` (how the probe reads the player count and the stop saves the world) and
`ZOMBOID_ADMIN_PASSWORD`, for the admin account `admin` (`ZOMBOID_ADMIN_USERNAME` names another). A fleet host renders its `.env` from the SecureString parameters under
`/spawnpoint/host/env/`, so create each one there under its own name; a host launched before that has to be replaced. A
missing one ends the start with `Compose configuration is invalid (… required variable … is missing a value …)` in the
host log. The image pins `latest` today; **pin a digest before the first AWS
session** ([ADR-0005](adr/0005-containerised-game-server.md)).

What that first session verifies is the one fact no documentation states: the exact wording of the `players` RCON
reply. The parser cross-checks the header count against the listed names and refuses when they disagree, so a wrong
guess costs instance minutes rather than stopping a server with people on it — but it does need looking at.

Mods are not wired: a modded Zomboid world needs the capture step described in [prior art](prior-art.md), because the
Workshop has no versions to resolve and this image exposes no variable for a mod list.

### Seeing what a restore could choose

The world's page in the panel has a Backups tab: the newest verified archives for the world, with the size, the time
they were stored and the head of the SHA-256 the key is addressed by. `backup.read` is the permission.

**What "verified" means here is exactly what a listing can prove**: the key carries a well-formed digest, which
`upload-world-backup.sh` puts there, and S3 holds a SHA-256 checksum for the object. That is checked without ever
downloading an archive. Anything in the prefix that fails those two checks is **counted and named as unverified rather
than dropped**, since a silently shortened list is how corruption stays invisible.

Each listed backup also names the release a restore puts it on: the release it ran
([ADR-0052](adr/0052-keep-a-release-while-a-generation-names-it.md), amended). The API reads it with one `HEAD` per
listed archive and never reads an archive body. The restore dialog shows that release. See
[Roll back a release](#roll-back-a-release) for how the release is found.

## Publishing a world without the overlay

A world reaches players over the ephemeral public address of the instance instead of ZeroTier by declaring two
fields in [`server/worlds/catalog.json`](../server/worlds/catalog.json):

```json
{ "id": "world", "connectivity": "raw", "auth": "external" }
```

`connectivity: raw` is the strategy; `auth` is the operator saying how players are authenticated, because the control
plane cannot see inside the container. Both the catalog validator on the host and a `check` block in
`infra/terraform` refuse a public world that declares no auth — the Terraform half matters because a port opened
there would outlive a refused start.

What the two fields do, once applied:

- **The security group opens that world's game port and nothing else.** The rule is derived from the catalog, and the
  port is read out of the game's own module, so nobody keeps a second list of numbers. With no world declaring a
  public strategy, the group has no inbound rules at all, exactly as before.
- **The address becomes the instance's current public IPv4**, read at session start from IMDSv2 — which answers the
  host and refuses a container, thanks to the hop limit the host root already sets. The panel and the bot compose it
  with the game's port the same way they compose the overlay address.
- **There is no address between sessions.** The IP is ephemeral and a stopped instance has none, so the panel shows
  nothing rather than yesterday's address. Players read the current one from the panel each session; that is what
  makes a domain unnecessary rather than merely optional.
- **ZeroTier is not required for that world's start.** The overlay check runs only for worlds that use it.

A public IPv4 is billed by the hour while the instance runs, which is pennies beside the instance itself, and nothing
at all while it is stopped.

The summary contract (the host answers with a JSON session summary) is live. The pipeline applies the roots in the order
that the contract needs: `infra/terraform`, then `infra/terraform-operations`, then the callers. See
[Apply by pipeline](#apply-by-pipeline).

## Import a world

Bring an existing world and the exact mods it runs on into the system, from the owner workstation:

```bash
scripts/import-world.sh <data-dir> <world-name> <mods-dir> <release> <game-version> <loader-version> [game]
```

Five steps, in an order where a failure never leaves a half-imported world looking whole: build the manifest → publish
the release (mods first, manifest last) → archive the world → upload the verified archive → write the world's release
pointer `worlds/<name>/release.json`. The pointer is **ADR-0030's document in its first real form**: `desired_release`
set to what was imported, `active_release` null until a start passes the health check.

- Importing a second world on the same pack is normal: the release upload reports `already_present`.
- Re-importing an existing world is refused: changing its release is a promotion, not an import.
- The same release version with different mod bytes is refused: releases are immutable.
- The optional seventh argument names the game (ADR-0034): the save sentinel, the archive shape and the manifest's
  `game` follow the game module, so a factorio import is judged by `saves/*.zip` rather than `level.dat`.
- A Minecraft save must sit in `<data-dir>/world`, the `level-name` the server is pinned to. A server that used
  another `level-name` keeps its save under that name: rename the folder and its `_nether`/`_the_end` siblings to
  `world` first, or the server opens a new, empty world. The world name names the backup, not the folder.

**Wired on the code side, pending apply.** `start-session.sh` now performs boot-time reconciliation: it reads the
current wipe's release state, ensures a verified local copy of the desired release (a cache on the data volume — an unchanged boot
downloads nothing, a tampered cache heals itself), and atomically reconciles the live mod directory before Minecraft
starts. A missing or malformed wipe state refuses the start, because guessing a release can corrupt worlds. The host's
IAM policy gains read access to `worlds/*` in the same Terraform change. The host `.env` must carry `RELEASE_BUCKET`.

Before that runtime cutover, adopt each legacy pointer into the explicit world/wipe model. The command is dry-run by
default, derives a deterministic first wipe ID, validates the matching ready preset and prints both destination keys:

```bash
scripts/migrate-world-state.sh world
scripts/migrate-world-state.sh vanilla
```

Review the output, then create only the missing generation state and world descriptor:

```bash
scripts/migrate-world-state.sh world --apply
scripts/migrate-world-state.sh vanilla --apply
```

For a legacy world that already has host-local data, keep the host stopped and adopt its data and mods into the
registered first wipe before allowing a start. The command stages and checksum-verifies a copy, atomically publishes
it, and leaves the legacy directories untouched as rollback evidence:

```bash
server/scripts/adopt-legacy-world-generation.sh world server/data server/mods
```

The operation is idempotent. An identical partial write is resumed; an existing object with different content is
refused. The legacy pointer remains read-only migration evidence and is no longer consulted by normal runtime paths.

## Adopt an existing server or single-player save

Import is the mechanics; adoption is the judgement around it. Two rules hold in every quadrant: version migrations
are one-way — a save opened on a newer game version does not go back — and the release must hold the exact mods the
save was played on, because missing content is how modded blocks and dimensions vanish.

**Minecraft, from a local server.** `import-world.sh` as above. If the old server ran `online-mode=true`, player
files are keyed by Mojang account UUIDs, and an offline-mode server (ADR-0022) derives UUIDs from names instead —
every player would spawn fresh with an empty inventory. Remap each player first:

```bash
server/games/minecraft/remap-offline-uuids.sh <data-dir>/<world-name> <player-name>
```

The name is case-sensitive. The tool moves `playerdata`, `advancements` and `stats` to the offline-derived UUID,
detects the source only when it is unambiguous, and refuses collisions before anything moved. If the old server was
already offline-mode, nothing to do.

**Minecraft, from a single-player save.** The save folder is a valid server world — copy it under `<data-dir>` and
import as above. Two extra steps first. The single-player mods folder is the *client* set: strip client-only mods
(maps, shader hooks — there is no reliable side metadata, this is a manual pass; they belong in the preset's
`client_only` list) and prove the subset with a local
session (ADR-0031) before importing. Then the same UUID remap, because a signed-in single-player character is keyed
by the Mojang UUID.

**Factorio, from a local server.** The easiest quadrant: `saves/*.zip` is already the archive contract's shape, and
`mod-list.json` never travels — it is regenerated from the mod directory at session start.

```bash
scripts/import-world.sh <factorio-data> <world-id> <factorio-data>/mods 1.0 2.0.77 2.0.77 factorio
```

**Factorio, from a single-player save.** Single-player and multiplayer saves are the same format, mods are not split
into client and server sides (clients auto-sync from the server on join), and a player's character is matched by
username — so the local-server steps above apply verbatim. The mods directory doubles as the profile's pin list:

```bash
server/games/factorio/derive-pins.sh <mods-dir>
```

prints `name:version` lines for `extras/mod-pins.txt`, and refuses a file it cannot pin rather than silently
dropping a mod from the derived profile.

## Promote a release

**Promotion is deployed and acceptance-tested.** Release construction has moved off the owner workstation:
the GitHub Action, narrow AWS OIDC role, CodeBuild project and its Standard Workflow are deployed. The infrastructure
is idle between builds and post-apply plans are clean. Release `1.1` completed the first end-to-end acceptance run:
GitHub OIDC → Step Functions → CodeBuild → 111 hashed JARs → manifest-last S3 publication, without starting EC2 or
changing a world pointer. See [the M3 command log](aws-m3-command-log.md).

Release `1.1` also completed the first promotion drill on 2026-08-26: boot reconciliation installed it, Minecraft
passed health, the workflow committed it active, then produced a verified backup and returned the originally stopped
EC2 to `stopped`. The two fail-closed defects found before that acceptance are recorded in the same command log.

Automatic rollback was acceptance-tested on 2026-09-13 with deliberately incomplete release `9.99`. The target start
failed, the workflow restored release `1.1` in a separate fenced session, verified it, backed up the world and returned
the originally stopped EC2 to `stopped`. Execution `promote-20260912T232003Z` completed `SUCCEEDED` with
`status=rolled_back`; no operator repair was required. The manifest is retained as evidence and must never be promoted
outside a rollback drill.

One-time secret setup, without putting the key value in shell history:

```bash
read -rsp 'CurseForge API key: ' CF_KEY && printf '\n'
printf '%s' "$CF_KEY" | aws ssm put-parameter \
  --name /spawnpoint/releases/curseforge-api-key \
  --type SecureString \
  --value file:///dev/stdin \
  --profile spawnpoint \
  --region eu-central-1
unset CF_KEY
```

The intended production sequence is:

1. GitHub Actions passes the profile ID, exact configuration commit and new release version to the AWS workflow through
   OIDC. It never receives the CurseForge key and never downloads a mod.
2. CodeBuild resolves the clean profile checkout, builds the exact manifest, uploads JARs first and the manifest last.
   The resulting candidate is inert: no pointer changes and no server starts.
3. Promote it: `scripts/promote-release.sh <world> <version>` — writes desired and composes Lifecycle V2 against the
   exact active session. Before the target starts, the promotion names the wipe's newest verified archive as its
   pre-promotion backup ([ADR-0030](adr/0030-desired-and-active-release.md), amended). Boot-time reconciliation applies
   the release; health and watchdog registration gate the commit. A stopped server is started for verification and
   stopped again afterwards.
4. A failed start rolls back by itself in a distinct fenced session: the pointer flips to the previous active and the
   server starts again on it.
   `status=rolled_back` in the output is the pipeline working, not failing.

`scripts/cut-release.sh` remains only a manual bootstrap/diagnostic path. The accepted production contract is the
GitHub-to-AWS builder above, and the game host never resolves CurseForge on boot.

The presets table's **Source** is the last Git commit touching that preset's entire
`profiles/<id>/` directory, not the latest repository commit. Publishers with full
history include `profiles/.source-revisions.json` in the hash-verified snapshot;
the catalog stores each entry as `source_commit`. This metadata lives outside
profile directories and does not invalidate their digests or ready releases.
Legacy publishers preserve the previous revision for unchanged profile digests.
A changed digest starts the entry `unbuilt` but keeps its earlier releases, each marked in `built_from` with the
digest it was built from (ADR-0042, amended). The panel shows such a release as ready and the build of the new
revision beside it. A new world or wipe needs a release of the current revision; a world that exists keeps using
its own release. The catalog publish also adds a release that has a manifest but is not listed.
Each entry's `source` (catalog schema 3, ADR-0116) and the immutable release manifests
retain the exact repository snapshot used for publishing/building; they are not rewritten
to the narrower path revision. A schema 2 catalog has this block once, at the top. One
catalog holds presets of several sources: a publish replaces only the presets of its own
source, and fails if its repository adds an id that another source holds.

### Operator builds in the panel

An Operator or Owner with `release.build` can open **Releases → preset actions**:

- **Build release** creates an unpublished candidate from the catalog's verified source snapshot.
- **Retry build** keeps the failed candidate's version and exact source snapshot; only its attempt counter changes.
- **Resume build** recovers a request saved before dispatch was confirmed. It reuses the same AWS execution identity,
  so a lost HTTP response cannot create another build.
- **Build new release** is offered after publication. A published manifest is never overwritten, including when
  later bookkeeping failed. Existing ready releases remain usable while another build runs or fails.

The browser supplies its observed profile digest and, for retry/resume, the expected candidate. A stale confirmation
is refused rather than silently building a different candidate. Concurrent GUI claims use an S3 conditional write.
The API also refuses while a GitHub-initiated build of that preset is running. Build requests are kept separately
under `preset-builds/<game>/<preset>.json`; they never change world pointers or start game sessions. The panel polls
while builds run, so leaving and reopening it does not own or cancel AWS execution.

Source snapshots must be cataloged by the current publisher (including each preset's `source.snapshot.key` and `sha256`). Legacy
catalogs remain readable, but cannot request builds until republished. Preset authoring remains in Git; this feature
does not write back into configuration repositories. The panel can adopt a historical GitHub attempt while its
execution history remains available and its pinned commit is provably the current snapshot or the profile's last
change. Adoption retains its release and source; it does not reinterpret unknown historical snapshots as current.

There is deliberately no general “upgrade this world without a wipe” action: successful construction of a modpack
does not prove save or world-generation compatibility. Assess compatibility before using the existing operator
promotion tools; use a new wipe where a release is incompatible.

### Server-only and players-only mods

A Minecraft preset of individual CurseForge files can split its mods by side
([ADR-0069](adr/0069-give-players-a-mod-set-of-their-own.md)). Put the extra mods in two more list files, in the same
format as `mods.source`, and name them in the profile:

```json
"mods": { "source": "extras/cf-mods.txt", "server_only": "extras/server-only.txt", "client_only": "extras/client-only.txt" }
```

The server runs `source` + `server_only`; the client pack holds `source` + `client_only`. Either list is optional. A
mod both sides need stays in `source`. The build refuses a side list that adds nothing, and a players' mod with the
name of a server mod but other bytes. Such a release also publishes `server.zip` and `full.zip`; the world's Releases
tab offers Client, Server and Full on the release row and lists every mod once.

### CurseForge modpack presets

A Minecraft profile can pin a complete CurseForge client/server pair instead of listing individual mods. The pin is
data inside the reviewed profile snapshot; changing either file ID is a new reviewed preset revision. For example,
[Prominence II: Hasturian Era](https://www.curseforge.com/minecraft/modpacks/prominence-2-hasturian-era) v4.1.4 is
project `466901`, client file `9184727`, and server-pack file `9184730`:

```json
{
  "schema_version": 1,
  "project_id": 466901,
  "file_id": 9184727,
  "server_pack_file_id": 9184730
}
```

Point the profile at that file and select the modpack resolver:

```json
{
  "minecraft_version": "1.20.1",
  "loader": { "type": "fabric", "version": "0.19.3" },
  "mods": {
    "source": "extras/curseforge-modpack.json",
    "resolver": "curseforge-modpack"
  }
}
```

The loader version in that example is a profile pin, not a moving default; use the exact primary loader recorded by
the selected client's `manifest.json`. The resolver refuses the build when the Minecraft or loader pin differs from
that archive.

The builder verifies both API records, their relationship, byte lengths and SHA-1 values. It resolves every client
manifest file into `mods`, `resourcepacks`, `shaderpacks` or `datapacks`, verifies those downloads, and preserves the complete
author-provided overrides tree (including additional folders). The resulting `client.zip` is a complete CurseForge
import archive: all pack content is embedded under the manifest's overrides directory, while the launcher installs
the pinned Minecraft and loader versions. Its manifest has an empty `files` array because those files are already
present; `spawnpoint-client-lock.json` preserves the upstream manifest and resolved file identities and hashes.
Extract the overrides directory to obtain the pack-specific game folder, or import the ZIP in a compatible launcher.
Files already bundled by the author in either archive can satisfy a dependency only when their provider hash and
size match. An unavailable dependency fails the release rather than producing a partial client pack.

When the author publishes an additional client archive containing files whose separate API downloads are disabled,
the source pin may include `client_mirror: {url, sha512, bytes}`. Its HTTPS URL, exact SHA-512 and size are reviewed
with the profile. The mirror only supplies candidates: each reused file still has to match the pinned CurseForge
file metadata. It cannot silently substitute another mod version or change the author's CurseForge overrides.

The builder hashes the server JARs into the release manifest and carries only deterministic
configuration roots into `server.overrides`. Starts download the resulting S3 release and never call CurseForge.
Archive launch scripts, worlds, logs, `server.properties`, operator lists and other mutable server state are ignored.

### Update a modpack preset

Use this procedure to move a modpack preset, for example Prominence II, to a newer upstream version. Do the steps in
this order.

1. Read every upstream changelog between the two versions, not only the newest. Write down each removed mod, each
   removed dimension and each "make a backup" note. A removed mod deletes its blocks, items and dimension from the
   save at the first load.
2. Edit the preset **in place** in the configuration repository, in one commit. A new preset directory cannot serve the
   existing world: a world never changes preset. Change these values:

   | File | Field | Value |
   | --- | --- | --- |
   | `profiles/<id>/extras/curseforge-modpack.json` | `file_id` | the new main file ID |
   | same | `server_pack_file_id` | the server pack of that file |
   | same | `client_mirror` | the new `.mrpack` URL, SHA-512 and size, if the preset has a mirror |
   | `profiles/<id>/profile.json` | `loader.version` | the loader in the new client `manifest.json`, if it changed |
   | same | `display_name` | the new upstream version, so the panel shows it |

3. Push to `main`. The publish workflow catalogs the new revision and builds it. Until the build ends, the preset is not
   built and a new wipe is refused. The previous release leaves the preset's list, but it stays in S3 and the world
   continues to run it. If the build fails, read its log, fix the commit and push again.
4. In the panel, open **Releases** and compare the mod list of the new release with the active one. Look for the mods
   from step 1.
5. Decide: keep the save (promote) or start a new wipe. Start a new wipe when the Minecraft version or the loader type
   changed, or when a removed mod holds things the players must keep.
6. Announce the update. Players must log off: a promotion refuses while players are online (`PromotionRefused`).
7. Promote. A configured world: `scripts/promote-release.sh <world> <release>`. A fleet world: in the panel, open the
   world's menu, select **Update release**, choose the release and type the world ID (Owner only,
   [ADR-0078](adr/0078-promote-a-fleet-world-from-the-panel.md)). The API is
   `POST /games/{gameId}/worlds/{worldId}/promote` with `{"release": "<release>"}`.
   A fleet world that never started has no save. **Update release** then switches its release at once, to any release of
   its preset that a new world may use, newer or older. It takes no backup and starts nothing. The API answers `200`
   with `{"result": "switched"}`. A world that ran, holds a backup, or has a session starting or running is refused
   (`world_already_started`, `session_active`); use the steps above.
8. A promotion keeps a pre-promotion backup and names it in its result (`prePromotionBackup`). Retention keeps it
   until the next promotion of that wipe.
9. Tell players to replace their whole instance with the new client pack (**Download client pack**, or `/pack` in
   Telegram). A client on the old pack cannot join, and the error does not say why.
10. To undo the update, follow [Roll back a release](#roll-back-a-release). Do not promote the old release again.

### A bigger host for one preset

A fleet world's host is sized by its game's `footprint` in `server/games/<game>/game.json` (Minecraft: 7168 MiB, 1
core). A heavy modpack can ask for more in its own `profiles/<id>/profile.json`, beside `display_name`:

```json
"footprint": { "memory_mib": 14336, "cores": 1.5 }
```

Both fields are required: `memory_mib` a whole number above 0, `cores` a number above 0. The catalog builder refuses
any other shape. The next start of each world on that preset asks EC2 for the footprint plus the host's reserve (1024 MiB,
0.5 core), with vCPUs rounded up. With the example that is 15 GiB and 2 vCPU, so a 2 vCPU / 16 GiB host such as
`r8i-flex.large` qualifies. `cores: 2` would round up to 3 vCPU, and only a 4 vCPU host meets that.
A promotion and a Spot move use the same footprint. Without the field, the world keeps its game's footprint. A
configured world on the persistent host is not affected.

### Extra mods on a modpack preset

ADR-0077. Add `"addons": "extras/addons.json"` to the profile's `mods` block, and pin each extra mod in that file.
`docs/examples/prominence-addons/addons.json` pins the unofficial Fabric port of Sophisticated Backpacks and
Sophisticated Core.

1. For each mod, choose one exact file for the pack's Minecraft version and loader. On Modrinth, copy the version id,
   file name, SHA-512 and size from `https://api.modrinth.com/v2/version/<version_id>`. On CurseForge, copy the
   project id and file id.
2. Set `side` by hand: `both`, `server` or `client`. Add every required dependency that the pack does not have. The
   build checks dependencies; it never adds them.
   A mod of the group's own fork has a third form, `github_release` (ADR-0079). See
   [A mod from a GitHub release](#a-mod-from-a-github-release).
3. Optional config: put files under `config.tree` in the six managed roots, and under `client/` for the client pack
   only. Name every pack file the tree overwrites in `config.replaces`.
4. Commit and push. The build refuses on any C1–C8 or config rule and names the rule and the addon. Fix the entry and
   push again.
5. The new release is the same preset with a new version. Building it changes no world. Put it into a world by a
   promotion (with the pre-promotion backup) or by a new wipe. Test it on a disposable world first.

At a pack update, keep the addon pins. If the build refuses because the pack now ships the same mod, remove the addon
entry. If a dependency is unmet, change the addon pin. Removing an addon from a world deletes its items, so read the
release diff first.

A server config that the mod keeps in the world's `serverconfig/` is world-owned. A changed default does not reach an
existing world; edit the file through the world's file links, or start a new wipe.

### A mod from a GitHub release

ADR-0079. Use it for the group's own public fork of a mod. `docs/examples/prominence-addons/addons-github-release.json`
shows the entry. Its commit and digest are placeholders; replace them with the real values.

1. The fork's repository must be public. No Spawnpoint change is needed: the config pull request, its review and its
   verify workflow (immutable release, digests, attestation) decide.
2. In the fork, turn on immutable releases. A tag workflow builds the JAR, attests it with `actions/attest` and
   publishes the release with the JAR and a `-sources.jar`. Keep the tag and the release while any Spawnpoint release
   carries the JAR.
3. Take the values from the release: `tag`, `asset`, the full `commit` that the tag points to, and the `workflow` path.
   Compute `sha512` and `bytes` from the downloaded asset, for example `sha512sum <asset>` and `stat -c %s <asset>`.
4. Add the entry to `extras/addons.json`. Use one source per entry. Do not name a URL: the builder makes it from the
   fields. A `+` in the tag or asset name is allowed.
5. Push. The builder downloads the asset without a token. It checks the size, then the SHA-512, and refuses on a
   mismatch. Then it runs C1 to C8. The release records `repository`, `tag` and `commit` as the source.
6. The builder does not check immutability or the attestation. The config repository's required CI check does
   (follow-up in that repository, see ADR-0079). Until that check is required, check them by hand:
   `gh release verify-asset <tag> <asset> -R <repository>` and
   `gh attestation verify <asset> --repo <repository> --signer-workflow <repository>/<workflow> --source-ref refs/tags/<tag> --source-digest <commit> --deny-self-hosted-runners`.
7. Do not pin the fork and the Modrinth port together. C4 refuses two addons with one mod id. To swap, replace the
   Modrinth entry with the `github_release` entry in one commit.

Do not promote during an active session unless it is urgent — the stop refuses while players are online
(`PromotionRefused`, pointer restored, nothing changed). Announce first.

If it ends `RollbackFailed`, `PromotedButRunning` or `RolledBackButRunning`: the pointer tells the truth about what
should be running, the execution history says where it stopped, and the running-hours alarm is the cost backstop.

## Roll back a release

There are two cases.

**The new release does not start.** The promotion rolls back by itself
([ADR-0030](adr/0030-desired-and-active-release.md)): the pointer goes back to the previous active release and the
world starts again on it in a separate session. The result is `status=rolled_back`. Nothing else is necessary.

**The new release starts, but the world is damaged** (items or a dimension are lost). Roll back by restore. Do **not**
promote the previous release again: the save now holds data of the new release, and loading it with the old mod set can
delete more.

1. Find the pre-promotion backup. The promotion result names it, and the wipe's pointer keeps it:

   ```bash
   aws s3 cp s3://spawnpoint-releases-${ACCOUNT_ID}/worlds/<world>/generations/<gen>/release.json - \
     --profile spawnpoint --region eu-central-1 | jq '.pre_promotion_backup, .releases_run'
   ```

   `pre_promotion_backup.release` is the release that ran before the promotion. `releases_run` lists each release the
   wipe ran, from the first start that committed it.
2. In the panel, open the world, then **Backups**. Find the archive and select **Restore** (`backup.restore`).
3. Read the release in the dialog. It must be the release in `pre_promotion_backup.release`. If the dialog names
   another release, or no release, cancel and continue with the note below.
4. Confirm. The restore backs up the current wipe, then opens a new wipe from the archive on the release that archive
   ran.
5. Start the world and check it in game.
6. Tell players to replace their instance with the client pack of the restored release.

How a restore finds the release of an archive, in this order:

| Source | When |
| --- | --- |
| The archive's metadata (`release`, with `release-source=active`) | Archives that a host uploaded after this change. The host reads the wipe's active release at each stop |
| The wipe's `releases_run` at the time the archive was stored | Older archives of a wipe that started at least once after this change |
| The wipe's `active_release` | Older wipes with no `releases_run` |
| The wipe's origin release (`current_generation.release`) | A wipe that never passed a start |

Note: an archive taken before this change, on a wipe that was promoted before this change, can show the wrong release.
The panel cannot choose another release. Do not restore it from the panel; restore it by hand onto the correct release
with [Restore the world](#restore-the-world).

Rollback by restore uses the same immutable releases as a deploy, which is why it can be trusted. See
[ADR-0008](adr/0008-versioned-mod-releases.md).

## A world's copy on a host (ADR-0048, amended)

Between sessions a generation world lives in S3. Each start lists the archives of the current wipe and opens the
newest; a host's copy is used as it is only when its `.spawnpoint-archive.json` names that archive. Read which archive a
host's copy is:

```bash
jq . /srv/spawnpoint/app/server/runtime/worlds/<worldId>/generations/<gen>/.spawnpoint-archive.json
```

- **`warning: this host held an older copy`** means the world ran on another host since this one held it. The older
  copy is at `generations/.<gen>.superseded` beside the current one, until the next time it is superseded. It is the
  place to look if a session ended without a backup on this host and its progress matters.
- **`error: could not list the backups of world …; refusing to start without them`** means S3 did not answer. Nothing was
  prepared; start again once S3 answers. A start never opens an empty world in place of an archive it could not list.
- **`warning: keeping the copy … which predates archive records`** appears once per copy prepared before this check
  existed. The next stop records its archive.

## Restore the world

Production restore is a panel action: the world's **Backups** tab, then **Restore**. The API route is
`POST /games/{gameId}/worlds/{worldId}/restore` with the permission `backup.restore`. A restore creates a new
generation (a new wipe) from the chosen archive, on the release that the archive ran
([ADR-0052](adr/0052-keep-a-release-while-a-generation-names-it.md)). The next start opens the newest archive of the
current generation from S3.

**Restoring by hand into a data directory does not work.** A world lives under
`runtime/worlds/<worldId>/generations/<generation>` on the host, and each start opens the newest archive of the
current generation from S3 (`server/scripts/prepare-world.sh`). A directory that someone restored by hand is ignored.

1. Stop the world and confirm that it is stopped (see [Stop the server](#stop-the-server)).
2. List the archives of the world. The prefix names the world id (`worlds/<worldId>/archives/`):

   ```bash
   aws s3api list-objects-v2 \
     --bucket spawnpoint-backups-${ACCOUNT_ID} \
     --prefix worlds/<worldId>/archives/ \
     --profile spawnpoint \
     --region eu-central-1
   ```

   `scripts/backups.sh` lists only the legacy world `world`, whatever world you mean.
3. Choose one, and check its date against when the damage was noticed. The most recent archive may already contain the
   corruption.
4. Restore it in the panel.
5. Start the world and verify in the game.
6. Record in the table above what was restored, from when, and how long it took.

To **inspect** an archive without restoring it, download and verify it on a workstation:

```bash
AWS_PROFILE=spawnpoint AWS_REGION=eu-central-1 \
BACKUP_BUCKET=spawnpoint-backups-${ACCOUNT_ID} \
  server/scripts/download-world-backup.sh <object-key> /tmp/world-from-s3.tar.zst

server/scripts/verify-archive.sh /tmp/world-from-s3.tar.zst
```

The restored world must be paired with the exact release that created it before Minecraft starts. In particular, do
not combine `REMOVE_OLD_MODS=true` with an absent or empty desired-mod list: the image will correctly reconcile the
directory to an empty set, and Forge will then reject dimensions belonging to the missing mods. The 2026-08-12 drill
reproduced this failure and succeeded after restoring all 111 JARs and disabling reconciliation for the smoke test.
Production restore uses the immutable release artefact rather than copying a mutable mod directory.

### When the archive itself is gone

Three things keep a world when its archives do not. Each is a read first and a write only with the owner's word.

- **A deleted archive.** The backup bucket is versioned, and a deleted archive stays as a noncurrent version for 30
  days. List the versions under the world's prefix, then copy the chosen version back as the current object:

  ```bash
  aws s3api list-object-versions --bucket spawnpoint-backups-${ACCOUNT_ID} \
    --prefix worlds/<worldId>/archives/ --profile spawnpoint --region eu-central-1
  ```

  ```bash
  aws s3api copy-object --bucket spawnpoint-backups-${ACCOUNT_ID} --key <object-key> \
    --copy-source "spawnpoint-backups-${ACCOUNT_ID}/<object-key>?versionId=<version-id>" \
    --profile spawnpoint --region eu-central-1
  ```

  Then restore it in the panel as above. A purged world removed every version on purpose; nothing brings it back.
- **A session volume the sweeper deleted.** Before it deletes an orphaned session volume, the sweeper keeps a snapshot
  tagged `ManagedBy=spawnpoint-session-volume-snapshot`, with the `SessionId` and `WorldId` tags of the volume, for 14
  days. Create a volume from the snapshot in the host's zone, attach it to a scratch instance, pack the world with
  `server/scripts/archive-world.sh`, check it with `verify-archive.sh`, upload it with `upload-world-backup.sh`, then
  restore that archive.
- **A lost lifecycle record.** `spawnpoint-lifecycle-v2` has point-in-time recovery for 35 days. A restore makes a new
  table; copy the one `server_id` item back into the live table, never swap the tables.

The first 2026-08-13 S3 drill downloaded
`worlds/world/archives/world-20260812T201024Z-e3909da890fa9a79364617bd4feb1f4c095cc519c1778918cfa6a85403252e87.tar.zst`,
verified all three stored facts (metadata digest, S3 checksum and byte length), extracted it and found no content
differences from the stopped source world. The first off-volume backup is therefore tested, not merely listable. See
[the M1 command log](aws-m1-command-log.md) (history).

## Recover from a lost instance

First decide which kind of host is lost. The instance tag shows it: `spawnpoint-game-host` is the configured host, and
`ManagedBy=spawnpoint-fleet` is a launched host.

**A launched host.** The world is safe in S3. A launched host has only a root volume, and nothing outlives it except
the archives that its stops uploaded.

1. Find the alarm. The sweeper raises `spawnpoint-fleet-sweep-failed` when a host holds reservations but EC2 says it is
   stopped, or when a host has no record for more than one hour. Details are in the CloudWatch logs of
   `spawnpoint-fleet-sweeper`.
2. Compare the instance's EC2 state with its host record. The record is the item `host#<instance-id>` in the lifecycle
   table:

   ```bash
   aws dynamodb get-item --table-name spawnpoint-lifecycle-v2 \
     --key '{"server_id":{"S":"host#<instance-id>"}}' --consistent-read \
     --profile spawnpoint --region eu-central-1
   ```
3. Preserve the available host logs before any manual termination.
4. The recovery point is the newest verified archive of the world in S3. Progress since the last stop or backup on that
   host is lost unless the host's disk is still readable. See
   [A world's copy on a host](#a-worlds-copy-on-a-host-adr-0048-amended).
5. Start the world again in the panel. A start opens the newest archive on a new host.

*Not verified:* the review found no command that releases a reservation on a host that no longer exists. If a start is
refused because of such a reservation, ask the person who owns the fleet code before you edit the lifecycle table by
hand.

**The configured host.** Its data volume is a separate Terraform resource (`aws_ebs_volume.data`) that outlives the
instance, and the instance has termination protection (`infra/terraform/compute.tf`).

1. Do not apply by hand. Merge the Terraform change; the pipeline applies it (see [Apply by pipeline](#apply-by-pipeline)).
   The pipeline refuses a delete or replacement of the host or the volume.
2. If the volume survived, the new instance attaches it.
3. If the volume is lost as well, restore the world from the newest verified archive (see
   [Restore the world](#restore-the-world)).
4. The volume is zonal. If the Availability Zone is unavailable, a zone change means restore, not reattach.
   See [ADR-0032](adr/0032-on-demand-single-instance.md).

## Break glass: SSM is not working

There is no SSH port and no key pair, by design. See [ADR-0007](adr/0007-ssm-instead-of-ssh.md). If the
instance is unreachable through SSM:

1. Do not add an SSH port to the security group. That is a permanent change made under pressure.
2. Check the agent status and the instance profile first — a missing permission is the usual cause.
3. If the agent is genuinely broken, replace the instance. On the configured host the world is on a separate volume. On a
   launched host the world is in S3. In both cases replacement is the cheaper path than getting a shell.

## Account bootstrap

One-time, manual, and done before anything else exists. Recorded here because Terraform does not know about any of it.

**The procedure, with its traps, is [docs/aws-account-checklist.md](aws-account-checklist.md).** This section records
what was actually done in *this* account.

Progress as of 2026-08-13: root and IAM-user MFA, billing access, IAM user and group, budget, SNS topic, confirmed email
subscription, budget-to-SNS delivery configuration, anomaly retune and the Availability Zone decision are done. The
cost allocation tag still has to be activated once a tagged billable resource makes it appear in Billing. The
read-only account checks live in [docs/aws-cli-checks.md](aws-cli-checks.md); the infrastructure execution logs are
[M0](aws-m0-command-log.md), [M1](aws-m1-command-log.md) and [M2](aws-m2-command-log.md).

Record here what was actually created:

| Item | Value |
| --- | --- |
| Administrative identity | IAM user `drarzter`, in group `admin`, with `AdministratorAccess`, virtual MFA and no access key; verified through the IAM API on 2026-08-13 |
| IAM Identity Center | **Deliberately not enabled.** Deferred to M1 — enabling it expires the free tier credits immediately |
| Account plan | **Free**, as of 2026-08-12. Keep the eligible `m7i-flex.large` while credits last; preserve an external world copy and move to Paid before expiry or a 16 GiB upgrade — see [docs/costs.md](costs.md) |
| Budget | **$20/month, fixed, all services, unblended.** Created 2026-08-12 |
| Budget alerts | 80% **forecasted** ($16) and 95% **actual** ($19), both publishing to `spawnpoint-alert`; verified through the Budgets API on 2026-08-13 |
| Cost anomaly monitor | **Default-Services-Monitor**, created by AWS, all services |
| Cost anomaly subscription | **Retuned** from the AWS default of `$100 AND 40%`, which could never fire on a ~$15 account. Now **$5 AND 40%**, individual alerts, delivered via SNS |
| SNS alert topic | `arn:aws:sns:eu-central-1:<account-id>:spawnpoint-alert` — Standard, with one confirmed email subscription. The account ID and email are deliberately not written here; query them through the CLI |
| Project tag | `Project=spawnpoint`; M0 also uses `Environment=m0` and `ManagedBy=manual` |
| Chosen Availability Zone | `eu-central-1a`, physical Zone ID `euc1-az2`; `m7i-flex.large`, `r8i-flex.large` and a public subnet were verified there on 2026-08-13 |
| M0 EC2 identity | Retired 2026-08-15: manual instance terminated, root and data EBS deleted, IAM role/profile deleted |
| M0 security group | Retired 2026-08-15: `spawnpoint-m0-minecraft` deleted after its ENI dependency audit returned empty |
| Cost allocation tag activated | TODO — **activate as soon as the first tagged resource exists.** [ADR-0002](adr/0002-host-on-aws.md) commits to a project tag; a cost allocation tag has to be activated in the billing console before it appears in cost data, and activation is **not retroactive**. Leave it and the early months have no per-project breakdown, permanently |

**The SNS topic is the convergence point** that [ADR-0020](adr/0020-email-channel.md) and
[ADR-0015](adr/0015-observability-and-alerting.md) describe: anomaly alerts publish to it now, budget alerts should be
pointed at it too, and the chat adapters subscribe to it later without either console page being touched again.

Each publisher needs its own statement on the topic policy, because each is a different service principal:
`costalerts.amazonaws.com` for anomaly detection, `budgets.amazonaws.com` for Budgets. Both with an
`aws:SourceAccount` condition, which restricts the grant to operations performed on behalf of this account.

**To tighten at M1**, when Terraform owns the topic: the default statement AWS generates allows `AWS: "*"` — scoped by
source account, but including `SNS:DeleteTopic`, `SNS:AddPermission` and `SNS:RemovePermission`. Acceptable on a
personal account, not least privilege. Narrow it to publish for the two services and subscribe for the owner.

**Budget actions are deferred to M1.** AWS Budgets can *act* rather than notify — stop EC2 instances at a threshold —
which is what the cost-guardrail placeholder in the [ADR index](adr/README.md) leans towards. Not done now for three
reasons: there is nothing to stop yet; it needs a purpose-built IAM role trusting `budgets.amazonaws.com` with
`ec2:StopInstances`, which Terraform should create scoped to the project tag; and it must be attached to an **actual**
threshold rather than a forecasted one. An action on a forecast would stop the server mid-session because the month was
busy.

### Which guardrails are actually live

As of 2026-08-12, one of five. The rest switch on by themselves as history accumulates, or arrive with later milestones.

| Guardrail | Live? |
| --- | --- |
| Budget, 95% actual ($19) | **Yes** |
| Budget, 80% forecasted ($16) | No — AWS cannot forecast a new account |
| Cost anomaly detection | No — needs about ten days to build a baseline |
| Running-hours alarm, [ADR-0015](adr/0015-observability-and-alerting.md) | Not built |
| Budget action that stops instances | Deferred to M1 |

As of 2026-09-29 the picture is: the budget's actual and forecast notifications, cost anomaly detection, the
running-hours alarm (`spawnpoint-running-hours`, ten consecutive hours) and the fleet sweeper's error alarm
(`spawnpoint-fleet-sweep-failed`) are all defined in Terraform and publish to `spawnpoint-alert`. What is still
missing is the M5 proof: none of the alarms has been forced in a recorded test, and the budget action that stops
instances remains deferred.

**Two things the budget does not yet cover, both temporary.**

**The forecast alert is inert until there is history.** AWS cannot forecast a new account, so for the first weeks only
the 95% actual alert works. That is the period when something is most likely to be left running by accident.

**So the practical exposure during M0 is about $19 and four to five days.** At $0.16758 an hour, $19 is roughly 110
running hours, which is how long a forgotten instance would run before an email arrives. Until the running-hours alarm
from [ADR-0015](adr/0015-observability-and-alerting.md) exists, the real guardrail is the habit of checking the console
after a session.

**Retune the budget once the bill is real.** $16 is 80% of $20 and the modelled spend is $15.55, so once the design is
actually running the forecast alert becomes noise. Move the budget to about $30 then, and keep the alerts where they
are.

## Bootstrap Terraform state

The chicken-and-egg step, performed once from a separate Terraform root. It has local state because the S3 bucket
cannot contain the state that creates that same bucket before it exists. Run every command from the repository root.

First authenticate and run the checks. `plan` is read-only; inspect its proposed bucket name and seven resources before
allowing the apply:

```bash
aws sso login --profile spawnpoint

docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/terraform-home \
  -v "$PWD:/workspace" \
  -w /workspace/infra/terraform-bootstrap \
  hashicorp/terraform:1.15.8 init -backend=false

docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/terraform-home \
  -v "$PWD:/workspace" \
  -w /workspace/infra/terraform-bootstrap \
  hashicorp/terraform:1.15.8 plan -out=tfplan
```

Only after the plan has been reviewed, create exactly what it contains:

```bash
docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/terraform-home \
  -v "$PWD:/workspace" \
  -w /workspace/infra/terraform-bootstrap \
  hashicorp/terraform:1.15.8 apply tfplan

docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/terraform-home \
  -v "$PWD:/workspace" \
  -w /workspace/infra/terraform-bootstrap \
  hashicorp/terraform:1.15.8 output -raw state_bucket_name
```

Write the ignored `backend.hcl` of every remote-state root for the account the profile signs in to, then initialise
the production root:

```bash
scripts/write-backend-config.sh

docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/terraform-home \
  -v "$PWD:/workspace" \
  -w /workspace/infra/terraform \
  hashicorp/terraform:1.15.8 init -backend-config=backend.hcl
```

`use_lockfile = true` in `backend.hcl` enables S3-native state locking. It is not a permanent AWS resource and needs
no DynamoDB table: Terraform creates a temporary `.tflock` object while an operation owns the lock.

Verify the actual controls, replacing `<bucket>` with the output above. These reads confirm versioning, all four public
access blocks, default encryption and the bucket-level public status:

```bash
aws s3api get-bucket-versioning --bucket <bucket> --profile spawnpoint
aws s3api get-public-access-block --bucket <bucket> --profile spawnpoint
aws s3api get-bucket-encryption --bucket <bucket> --profile spawnpoint
aws s3api get-bucket-policy-status --bucket <bucket> --profile spawnpoint
```

Record the created bucket name in the reference table. Keep a private copy of the ignored bootstrap state until a
restore/import of that state has been tested. The bucket has `prevent_destroy`; never weaken it during ordinary cleanup.

**Performed 2026-08-13.** Terraform created `spawnpoint-tfstate-${ACCOUNT_ID}`; versioning, SSE-S3, owner enforcement,
all four public-access blocks, non-public policy status and the TLS-only policy were verified through `s3api`. A real
production-root plan exercised S3-native locking. Because bucket versioning also versions short-lived `.tflock`
objects, a narrow lifecycle rule now expires obsolete lock versions after one day without expiring any state version.
The final bootstrap plan reported `No changes`.

## Tear down and rebuild

**A full teardown is not a supported procedure.** `terraform destroy` fails by design:

- The lifecycle table has `prevent_destroy` and deletion protection (`infra/terraform/lifecycle-state.tf`).
- The storage buckets have `prevent_destroy` (`infra/terraform-storage/storage.tf`).
- The configured host has termination protection.
- The pipeline refuses every delete or replacement unless the root's `destroy-allowed.txt` names the exact address.
  Only control-plane wiring may be listed (`scripts/_terraform-destroy-allow.sh`). The deployment role has no IAM
  permission to delete the host, the volume, the buckets or the tables.

For a season when nobody plays, do nothing. A launched host is terminated by the drain, and the configured host stays
stopped. The stopped configured host's volume and the S3 storage still cost money; see [docs/costs.md](costs.md).

To remove the whole deployment, the owner makes a deliberate change in each root and removes the guards by hand. Take a
final archive of every world first, and verify it. Treat this as a separate project.

## Monthly cost check

Five minutes, and it is how orphaned resources are found.

1. Cost Explorer, grouped by service, this month against last.
2. Compare against [docs/costs.md](costs.md), and update the model if reality disagrees.
3. Look for anything billed while nobody played — that is either a fixed cost that was not planned, or an
   orphan.
4. Confirm the Budgets alarm threshold is still sensible.

## When an alarm fires

All alarms publish to the `spawnpoint-alert` topic.

| Alarm | First check |
| --- | --- |
| `spawnpoint-running-hours` | The configured host only: has it run 10 hours in a row? Did the idle watchdog run? Is a player online? A launched host is not watched by this alarm. |
| `spawnpoint-idle-watchdog-v2-failed`, `-timed-out` | Open the execution. `Spawnpoint.V2WatchdogBlind` means the host was unobservable and was left running. |
| `spawnpoint-start-server-v2-failed`, `-timed-out` | Open the execution history. It shows which boundary failed (EC2, SSM or the host command). |
| `spawnpoint-stop-server-v2-failed`, `-timed-out` | A stop that could not verify its archive is the backup-failed signal. Was the world saved? Is the bucket policy intact? A refusal because players are online does not raise it. |
| `spawnpoint-drain-host-v2-failed`, `-timed-out` | A launched host may be left running. See [Fleet host left behind after a stop](#fleet-host-left-behind-after-a-stop). |
| `spawnpoint-fleet-sweep-failed` | The sweeper found a host that needs a person. See [Recover from a lost instance](#recover-from-a-lost-instance). |
| `spawnpoint-egress` | Which host sent more than the limit in one hour? Check the EC2 `NetworkOut` metric per instance. |
| `spawnpoint-backup-retention-failed` | The daily retention Lambda failed. See its CloudWatch logs. |
| `spawnpoint-release-reconciler-*`, `spawnpoint-release-retirement-errors` | Release storage. See [the release storage runbook](release-storage-runbook.md). |
| Budgets threshold | Cost Explorer by service. Look for an always-on resource that should not exist. |

No alarm exists for a container restart loop or for a full volume. Watch the Grafana dashboard of the host and the
session's logs (`scripts/logs.sh`, configured host only).

## Placement settings (ADR-0054)

Placement is a setting on the access-api root, read by the API and the bot when they start a session: `placement`
(`single` by default — the configured instance, as before; `shared` — the configured and launched hosts participate;
`fleet` — only launched hosts participate, so portable worlds scale to zero) and `launch` (`disabled` by default;
`enabled` lets a start that nothing has room for create a host). Production receives these from the repository
variables `SPAWNPOINT_PLACEMENT`, `SPAWNPOINT_LAUNCH` and `SPAWNPOINT_FLEET_HEADROOM_MIB`. An absent variable keeps the
safe default: `single`, `disabled` and `0`. Do not read a default in Terraform as the production value. The deploy pins
`app_commit` to the tested commit automatically.

**Current production values** (from [the rollout](capacity-allocation-rollout.md), 2026-09-22): `fleet`, `enabled`, no
headroom. Check the repository variables before you rely on this line.

To change a value, change the repository variable and let the pipeline deploy. When `launch` is `enabled`, the pipeline
first runs `scripts/check-fleet-readiness.sh`, which fails if a host parameter is missing (see
[Launched hosts](#launched-hosts-adr-0054-phase-12)). To revert, set `SPAWNPOINT_PLACEMENT=single`. Sessions that are
already running finish as they began, because every host command carries the slot it started with. The acceptance run
of the rollout is `scripts/acceptance-capacity-allocation.sh`; its written report is still owed, and the
`docs/acceptance/` directory does not exist.

Two things `shared` cannot do, and should not surprise anyone: two configured worlds of the same game still take
turns, because they share the game's lifecycle record (fleet worlds have their own, ADR-0062), and a world whose
record says `configured` starts only on the configured host (ADR-0097).

## Feature flags (ADR-0107)

The parameter `/spawnpoint/flags` switches a panel feature off, or narrows the skins, without a release. It holds JSON:
`off` lists capability names (the keys of `capabilityRoutes` in `lambdas/src/handlers/api/capabilities.ts`), and
`skins` lists the skins the panel may wear. Both are optional. Terraform creates it as `{}` and does not overwrite it.

```bash
aws ssm get-parameter --name /spawnpoint/flags --query Parameter.Value --output text
aws ssm put-parameter --name /spawnpoint/flags --overwrite --type String --value '{"off":["worldLog"]}'
aws ssm put-parameter --name /spawnpoint/flags --overwrite --type String --value '{}'   # everything on again
```

A change applies within about a minute (the API caches the flags for 60 seconds per container). A switched-off route
answers 404 `feature_off`. Invalid JSON keeps the last good value; the API logs `feature flags:` in
`/aws/lambda/spawnpoint-access-api`. A `skins` list must include `console`, or the panel ignores it.

## Delete the persistent host (ADR-0100)

Once every world has moved to the fleet, the worlds page shows "No world is placed on spawnpoint-game-host" with
**Delete host**. Stop the host first. The dialog asks for the host's name and whether to keep a snapshot of the data
disk. The operation `spawnpoint-delete-host` then snapshots (if chosen), terminates the host and deletes its data disk
and its CPU alarm. A kept snapshot is named `spawnpoint-deleted-host-data`; list it with:

```bash
aws ec2 describe-snapshots --owner-ids self --filters Name=tag:Name,Values=spawnpoint-deleted-host-data
```

Terraform no longer creates the persistent host after this change; it only forgot the resources, so the first deploy
deletes nothing.

## Launched hosts (ADR-0054, phase 12)

A host that the control plane launches for a session has no data volume. At first boot it checks this repository out at
the commit its `AppCommit` tag names and renders its runtime `.env` from Parameter Store. It enables only the `raw` and
`route53` connectivity adapters, so it does not join an overlay network (`server/user-data-fleet.sh.tftpl`).

Before `launch` is enabled (`SPAWNPOINT_LAUNCH=enabled`, `disabled` by default), put the environment where the host
will find it. Use one parameter per key. These are the keys that `scripts/check-fleet-readiness.sh` requires:

```bash
for key in CF_API_KEY RCON_PASSWORD GRAFANA_ADMIN_PASSWORD BACKUP_BUCKET RELEASE_BUCKET AWS_REGION; do
  aws ssm put-parameter --name "/spawnpoint/host/env/$key" --type SecureString --value '<value>' --overwrite --profile spawnpoint --region eu-central-1
done
```

Check them without printing a value (the script prints only the names of missing parameters):

```bash
scripts/check-fleet-readiness.sh
```

A launched host runs one observability tier for every session on it. Grafana and Prometheus bind to loopback by default
(see `server/README.md`), so a launched host exposes neither.

`app_commit` on the access-api root names the commit that a launched host checks out. The pipeline sets it to the
tested commit. The renderer that the bootstrap uses is `server/scripts/render-host-env.sh`; it refuses a parameter whose
last segment is not an environment name and a value that spans lines.

## Apply by pipeline

Do not apply a Terraform root by hand. After a merge to `main`, the `Check` workflow runs. If it succeeds, the
production workflow (`.github/workflows/deploy-production.yml`) builds a deploy plan from the changed files
(`scripts/deployment_plan.py`). The plan names the roots to apply, in this order: `infra/terraform-guardrails`,
`infra/terraform-storage`, `infra/terraform-domain`, `infra/terraform`, `infra/terraform-releases`,
`infra/terraform-operations`, `infra/terraform-access`, `infra/terraform-bot`, `infra/terraform-access-api`,
`infra/terraform-web`. The roots `infra/terraform-github` and `infra/terraform-identity-admin` go through the separate identity
workflow (`deploy-identity.yml`), after the owner approves its gate. Roots that are managed by hand get a manual review
step that reports the required work.

`.github/workflows/deploy-infrastructure.yml` applies each root with `scripts/terraform-apply-safe.sh`. The job runs in
the `production` environment. The script refuses a delete or replacement unless the root's `destroy-allowed.txt` names
the exact address. A pull request gets a read-only plan from `scripts/terraform-plan-safe.sh`.

Settings that production reads come from repository variables (`SPAWNPOINT_PLACEMENT`, `SPAWNPOINT_LAUNCH`,
`SPAWNPOINT_FLEET_HEADROOM_MIB`, `SPAWNPOINT_RELEASE_SWEEP_DRY_RUN`, and others). See the `env` block of
`deploy-infrastructure.yml` for the list.
