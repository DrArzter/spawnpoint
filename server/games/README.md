# Adding a game

A game is a directory holding `game.json`, `game.sh` and its Compose file
([ADR-0034](../../docs/adr/0034-per-game-adapter.md), [ADR-0088](../../docs/adr/0088-a-game-declares-its-facts-once.md)).
`game.json` is the manifest: the facts the host, the Lambdas, Terraform and the release builder all read (ports,
slots, default auth, footprint, capabilities, release facts). `game.sh` holds what only the host needs — its Compose
files and service — and the hooks, with a comment that gives the reason for each fact in the manifest. A new game is
listed once more, in `lambdas/src/control-plane/game-modules.ts`; a test fails until it is. The contract is in
[`_dispatch.sh`](_dispatch.sh). A world names its game in its record; a record that names none is Minecraft
([ADR-0089](../../docs/adr/0089-a-record-that-names-no-game-belongs-to-the-legacy-module.md)).

A server that also talks to its clients on other ports lists them in `connect.extra_ports`
(`[{"port": 16262, "protocol": "udp"}]` for Project Zomboid). Terraform opens each one beside the game's own port, and
`server/tests/compose-bindings-test.sh` holds them to the same binding rule: on the session's address, never on every
address.

`load_game` runs `game_check_contract`: a module that lacks a required hook is refused with a message that names it.

`interruption` says how a session saves when its Spot host is taken back
([ADR-0103](../../docs/adr/0103-one-interruption-pipeline-for-every-game.md)): `"save": "live"` when `game_save`
writes the world while the game runs, `"stop"` when only a graceful stop does, and `save_budget_seconds`, the
measured worst case. `capabilities.spot` may be `true` only with this block, a budget of at most 90 seconds, and a
measured section in `docs/measurements.md`.

What a launch needs is in the manifest too ([ADR-0108](../../docs/adr/0108-a-game-declares-what-its-launch-needs.md)).
`required_secrets` lists the `.env` keys the game reads from `/spawnpoint/host/env/` (`[]` when none); the API
refuses to start a session while one is missing. `start_timeout_seconds` (default 600) is how long `start.sh` waits
for the game to serve. `server/tests/game-requirements-test.sh` fails when a Compose file requires a variable that is
neither declared nor set by a host script, or runs an image that is not pinned by digest.
`GAME_REQUIRED_HOOKS` and `GAME_OPTIONAL_HOOKS` in `_dispatch.sh` are the lists, and its header describes each hook.

| Kind | Hooks |
| --- | --- |
| Required | `game_query_players_raw`, `game_parse_player_count`, `game_save`, `game_save_paths`, `game_save_sentinel`, `game_archive_sentinel_regex`, `game_tick_time_ms` |
| Optional | `game_ready` (a shared default exists), `game_console`, `game_announce`, `game_save_excludes`, `game_mod_data_paths`, `game_prepare_runtime`, `game_prepare_installed_runtime`, `game_prepare_session`, `game_legacy_mods_directory`, `game_apply_release_overrides`, `game_render_whitelist`, `game_reload_whitelist` |

Two more optional inputs: `GAME_DATA_OWNER` (a `uid:gid`, default `1000:1000`) and `settings.json` beside `game.sh`.
`game_render_whitelist` and `game_reload_whitelist` go together: `apply-whitelist.sh` needs both.

What follows is not the contract but the house rules for filling it in. Both were learned by getting Factorio wrong
first, and they cost nothing to apply to the next game.

## Own your resolvers

A game whose presets build releases names its resolvers in `release.resolvers`; `release.resolver` is the default.
Each one is `resolvers/<resolver>.sh` in the module, and the release builder runs it through
`server/scripts/resolve-profile-mods.sh` as `<resolver>.sh <list> <new-output-directory>`, with
`RESOLVE_GAME_VERSION`, `RESOLVE_LOADER_TYPE` and `RESOLVE_LOADER_VERSION` set. It writes `mods/` and may write
`overrides/` and `client.zip` beside it. It reads its own credentials from the environment and fails without them only
when it has to download. Steps the resolvers share live in `release/`; a game that takes addons (ADR-0077) has
`release/add-addons.sh <addons.json> <profile-directory> <stage>` and
`release/extend-client-pack.sh`, which adds them to the players' pack. The shared scripts never name a game or a resolver,
and `server/tests/aws-release-builder-test.sh` fails when a declared resolver or a release step is not in the bundle
(`infra/terraform-releases/release-builder.tf`).

## Assume the server authenticates nobody

`default_auth` in `game.json` is a claim about **the server as this project runs it**, never about what the game supports.
Write `none` unless a player's identity is actually verified by the configuration in this repository, and let the
operator declare the stronger case per world.

Getting this wrong is not a cosmetic error: the gate-versus-auth invariant
([ADR-0033](../../docs/adr/0033-connectivity-as-a-strategy.md)) reads the default to decide whether a world may be
published without an overlay in front of it. An optimistic default silently permits an open server.

The trap has the same shape every time — a fact that frees the server from needing an account also removes its
ability to verify one:

| Game | Optimistic reading | What the configuration actually does |
| --- | --- | --- |
| Minecraft | Mojang accounts are verified | `online-mode=false` ([ADR-0022](../../docs/adr/0022-minecraft-account-as-linked-identity.md)) verifies nobody |
| Factorio | the server checks players against factorio.com | verification needs a *visible* server holding credentials; this one is hidden, which is why it needs no account |
| Project Zomboid | Steam identities are verified | true only with Steam authentication enabled and the server registered with Steam; a direct-connect server without it verifies nobody, and this project has not exercised that configuration |

## Build the client pack unless the game genuinely cannot use one

Publication builds `releases/<game>/<preset>/<release>/client.zip` from the release's own mod files and the game's own install notes
(`upload-release.sh`). Automatic in-game delivery — Factorio's mod sync, Zomboid's Workshop download — is the normal
path, not a guarantee: a client that cannot reach the upstream source still needs the exact files, and the release
already holds them, so the pack costs one zip.

Write the install notes in the game's own vocabulary — its mods folder on each platform, and why old files are
deleted rather than merged. Never let another game's instruction stand in: `write_install_notes` fails loudly for a
game it does not know, deliberately.

Skip the pack only for a game whose players install nothing locally — a server-side plugin loader, for example
(distribution model E in [docs/prior-art.md](../../docs/prior-art.md)).

## Do not trust an undocumented response format

The player probe's parser decides whether a server is empty, and "empty" stops an instance. When a game's reply
wording cannot be verified against documentation — Project Zomboid's `players` output is the case that forced this —
make the parser **self-checking** rather than optimistic: read the count one way, count the listed players another,
and refuse unless they agree. A refusal is read as "not idle" by the probe and as a refusal by the stop, so the
failure costs a few minutes of instance time. A wrong count in the other direction stops a server with people on it.

## Share a probe transport, never a parser's trust

A transport that more than one game speaks lives in [`_probes/`](_probes), with its own fake-server test: A2S in
`a2s-client.py` and `a2s.sh` ([ADR-0075](../../docs/adr/0075-a2s-as-a-probe-transport.md)), HTTP in `http-client.py`
and `http.sh` ([ADR-0076](../../docs/adr/0076-http-and-telnet-probe-transports.md)), Source RCON in `rcon-client.py`
and `rcon.sh` (Factorio and Project Zomboid). Its parser makes two
readings agree before it prints a count. Every game names the port its probe speaks to as `probe_port` in `game.json`: RCON, a Steam query or a REST API. The
port takes the slot's probe place and stays on `127.0.0.1`. A transport's credential lives in the host's runtime
`.env`, never in a world setting or a world's archive, and an HTTP game's transport reduces its replies to counts, so
no player name or address reaches the probe's log.

## Read an egg, never run one

A Pterodactyl or Pelican egg is research for the person who writes the module
([ADR-0074](../../docs/adr/0074-eggs-are-a-reference-not-a-runtime.md)). Check each fact from it, never copy its stop
value or its defaults unchecked, and keep the MIT notice beside any text copied from it.

## Run on a slot, or say why not

A placed session ([ADR-0054](../../docs/adr/0054-place-a-session-on-a-host-with-room.md)) arrives with
`SPAWNPOINT_SLOT`. The dispatcher gives it a Compose project named for its world, the ports of its slot
(`SPAWNPOINT_GAME_PORT`, `SPAWNPOINT_PROBE_PORT`, `SPAWNPOINT_GAME_PORT_2`) and the memory limit of its footprint; a
module takes part by:

- publishing its host ports from those variables, defaulting to the game's own so an unplaced session is unchanged —
  the container side never changes;
- naming `probe_port`, and reading its host side from `SPAWNPOINT_PROBE_PORT` where the probe speaks from the
  host. The dispatcher still reads `GAME_RCON_PORT` and exports `SPAWNPOINT_RCON_PORT`, the old names, for a module
  that has not moved;
- shipping `GAME_FOOTPRINT_COMPOSE_FILE`, a two-line overlay that turns `SPAWNPOINT_FOOTPRINT_MEMORY_MIB` into the
  game container's `mem_limit`;
- keeping its observability part in two files: `GAME_OBSERVABILITY_COMPOSE_FILES` carries the tier inside an unplaced
  session, as it always has; `GAME_HOST_OBSERVABILITY_COMPOSE_FILE` is what a placed session includes instead — an
  overlay that puts the `spawnpoint.scrape`, `spawnpoint.scrape_port` and `spawnpoint.scrape_job` labels on the game's
  exporter and joins it to the `spawnpoint-observability` network, where the host's own tier
  (`observability/compose.host.yaml`) finds it. A game with no exporter declares neither;
- declaring `slottable` in `game.json`. `true` means a client connects to the port the address names and the server announces
  no other. Project Zomboid tells its clients to continue on a second port, so it is `false` until its ini can be
  rendered from the slot, and a slot other than zero is refused for it with that reason.

## The rest of the checklist

- `game_save` flushes the live game using its own protocol. `game_save_paths`, `game_save_sentinel` and
  `game_archive_sentinel_regex` describe **this** game's save. A borrowed
  sentinel passes tests and loses worlds. They receive the world's name, which names its backups; where the save
  sits comes from the game's own settings, not from that name. Minecraft's folder is the `level-name` that
  `compose.yaml` pins as `LEVEL`, and a world created from a preset has an id such as `minecraft-rostik-1a2b3c4d`.
- `game_save_paths` names everything the world owns, not only the level. Minecraft adds `plugins`, `bukkit.yml`,
  `spigot.yml`, `config/paper-global.yml`, `config/paper-world-defaults.yml` and the release's `world_data` paths
  when they exist. The optional `game_save_excludes` leaves caches and release-owned files out of those paths. Its
  patterns are anchored and `*` stops at a slash, so `libraries` does not match `world/libraries`. The optional
  `game_mod_data_paths` names the folders of the mods directory that hold world data. They are archived under
  `mods-data/` ([ADR-0034](../../docs/adr/0034-per-game-adapter.md)).
- `settings.json`, when a game offers game settings ([ADR-0064](../../docs/adr/0064-let-a-world-carry-game-settings.md)), lists
  each one: id, label, kind (`choice`, `integer`, `boolean` or `text`), the values it may take, its default and `env`, the
  container variable it becomes. Give every `env` an entry with no value in the game's compose file, so a setting
  nobody set never reaches the container. Never list a setting the platform depends on: a port, RCON, the whitelist,
  online mode, the save folder or memory. `server/tests/game-settings-test.sh` checks every definition file.
- The player probe's `key=value` output never varies by game; only what produces the values does.
- `game_tick_time_ms` prints milliseconds per tick for `scripts/measure-tick.sh`, the reading the acceptance of
  [ADR-0054](../../docs/adr/0054-place-a-session-on-a-host-with-room.md) compares alone and beside a neighbour;
  a game that cannot report one exits 2 and says why, as Project Zomboid does.
- Reuse packaging rather than building an image ([ADR-0005](../../docs/adr/0005-containerised-game-server.md)), pin
  it by digest, keep the game port off the public interface, and keep operator surfaces (RCON, telnet) on localhost.
- Cover the module in `server/tests/game-adapter-test.sh`: both parsers, the real transport against a fake server,
  dispatch through the catalog, the archive path, and the manifest axis.
