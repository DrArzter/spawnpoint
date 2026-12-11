#!/usr/bin/env bash

# The minecraft module is the extracted original behaviour, verbatim: the
# default game must be indistinguishable from the pre-adapter scripts, because
# the deployed workflows invoke those scripts with no game named.
#
# shellcheck shell=bash
# shellcheck disable=SC2034  # the GAME_* constants are the module's interface, read by _dispatch.sh consumers

GAME_COMPOSE_FILES="compose.yaml:compose.release.yaml"
GAME_OBSERVABILITY_COMPOSE_FILES="compose.minecraft-observability.yaml"
GAME_HOST_OBSERVABILITY_COMPOSE_FILE="compose.minecraft-host-observability.yaml"
GAME_FOOTPRINT_COMPOSE_FILE="games/minecraft/compose.footprint.yaml"
GAME_COMPOSE_SERVICE="mc"
# Why the facts in game.json are what they are (ADR-0088):
# - probe_port: the probe speaks RCON inside the container (rcon-cli), so no
#   host port is published; the port names the window layout all the same.
# - slottable: the client connects to whatever port the address names and the
#   server announces none, so a slot's host port forwards cleanly.
# - default_auth none: online-mode=false (ADR-0022) authenticates nobody, so
#   minecraft worlds need a gating connectivity unless the catalog declares
#   auth handled (ADR-0033).
# - footprint: a 4 GiB heap was measured near 6 GiB of container memory, and
#   the limit sits above the peak, not on it. The container, not the JVM, is
#   what the host counts (ADR-0054).

# The server's level-name, which compose.yaml pins as LEVEL. The save lives in
# this folder of the world's data directory. The world's name names its
# backups, not this folder: each world has a data directory of its own, and a
# world created from a preset has an id such as minecraft-rostik-1a2b3c4d.
MINECRAFT_LEVEL_NAME="world"
MINECRAFT_GAME_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../../scripts/_release-manifest.sh
source "${MINECRAFT_GAME_DIR}/../../scripts/_release-manifest.sh"

# A legacy world's mods live where the pre-adapter scripts kept them: the
# server's own mods folder, whatever the world's mods directory says.
game_legacy_mods_directory() {
  printf '%s\n' "${SERVER_MODS_DIR:-${SERVER_DIR}/mods}"
}

# A modpack release carries managed server overrides (ADR-0077); they land in
# the world's data directory before the server starts.
game_apply_release_overrides() {
  local release_directory="$1"
  "${MINECRAFT_GAME_DIR}/../../scripts/reconcile-server-overrides.sh" "${release_directory}" \
    "${SPAWNPOINT_WORLD_DATA_DIRECTORY:-${SERVER_DIR}/data}"
}

game_prepare_runtime() {
  local manifest="$1" loader_type loader_version minecraft_version
  # The release's Minecraft part (ADR-0116): the game version and the loader.
  # A release without a loader is vanilla; a schema 1 release names it.
  loader_type="$(release_manifest_jq -r "${RELEASE_MANIFEST} manifest_spec.loader.type // \"vanilla\"" "${manifest}")"
  loader_version="$(release_manifest_jq -r "${RELEASE_MANIFEST} manifest_spec.loader.version // empty" "${manifest}")"
  minecraft_version="$(release_manifest_jq -r "${RELEASE_MANIFEST} manifest_spec.version // empty" "${manifest}")"
  case "${loader_type}" in
    vanilla | forge | neoforge | fabric | quilt) ;;
    *)
      printf 'error: unsupported Minecraft loader in release: %s\n' "${loader_type}" >&2
      return 1
      ;;
  esac
  [[ -n "${minecraft_version}" ]] || {
    printf 'error: Minecraft release is missing its game version\n' >&2
    return 1
  }
  # Vanilla is versioned by the game itself; a mod loader by its own version.
  [[ "${loader_type}" == vanilla || -n "${loader_version}" ]] || {
    printf 'error: Minecraft release is missing its loader version\n' >&2
    return 1
  }
  export SPAWNPOINT_MINECRAFT_TYPE="${loader_type^^}"
  export SPAWNPOINT_MINECRAFT_VERSION="${minecraft_version}"
  export SPAWNPOINT_MINECRAFT_LOADER_VERSION="${loader_version}"
}

game_query_players_raw() {
  rcon list
}

# The reply, or the transport's failure: its status is the caller's answer.
game_console() {
  local command="$1"
  rcon "${command}"
  return $?
}

# One line to every player, as the server's own chat line.
game_announce() {
  local text="$1"
  rcon "say ${text}"
  return $?
}

game_save() {
  local save_result
  rcon save-off >/dev/null
  if ! save_result="$(rcon save-all flush)"; then
    rcon save-on >/dev/null || printf 'warning: failed to re-enable Minecraft autosave\n' >&2
    return 1
  fi
  rcon save-on >/dev/null || printf 'warning: failed to re-enable Minecraft autosave\n' >&2
  printf '%s\n' "${save_result}"
}

# Readiness, extracted verbatim from start.sh: the pinned image carries a Docker
# health check, and where one exists both it and a working control path are
# required.
game_ready() {
  local health="$1"
  [[ "${health}" == "healthy" || "${health}" == "none" ]] && rcon list >/dev/null 2>&1
}

game_parse_player_count() {
  local response count
  response="$(cat)"
  count="$(sed -nE 's/^There are ([0-9]+) of a max of [0-9]+ players online.*$/\1/p' <<<"${response}")"
  [[ "${count}" =~ ^[0-9]+$ ]] || return 1
  printf '%s\n' "${count}"
}

# The level and its dimension siblings (world_nether, ...), then what the world
# owns beside them (ADR-0010): plugin folders, the Paper and Bukkit server
# files, the player lists the server keeps (operators, bans, an unmanaged
# whitelist and the name cache, so a fresh host does not forget who is an
# operator), and the world_data paths the installed release keeps out of its
# managed config roots (ADR-0077), with the marker that names them so a new
# host keeps them too. A managed whitelist (ADR-0066) is rewritten at start.
game_save_paths() {
  local data_dir="$1" _world_name="$2" path
  local marker="${data_dir}/.spawnpoint-overrides.json"
  local -a paths=()
  mapfile -d '' paths < <(find "${data_dir}" -mindepth 1 -maxdepth 1 -type d -name "${MINECRAFT_LEVEL_NAME}*" -printf '%f\0' | sort -z)
  [[ ! -d "${data_dir}/plugins" || -L "${data_dir}/plugins" ]] || paths+=("plugins")
  for path in bukkit.yml spigot.yml config/paper-global.yml config/paper-world-defaults.yml \
    ops.json banned-players.json banned-ips.json whitelist.json usercache.json; do
    [[ ! -f "${data_dir}/${path}" || -L "${data_dir}/${path}" ]] || paths+=("${path}")
  done
  if [[ -f "${marker}" && ! -L "${marker}" ]] && jq -e '(.world_data // []) | length > 0' "${marker}" >/dev/null 2>&1; then
    paths+=(".spawnpoint-overrides.json")
    while IFS= read -r path; do
      if [[ -e "${data_dir}/${path}" || -L "${data_dir}/${path}" ]]; then paths+=("${path}"); fi
    done < <(jq -r '.world_data[] | select(type == "string" and test("^(config|defaultconfigs|kubejs|scripts|global_packs|openloader)(/[^/\\\\]+)+$") and (split("/") | all(. != "." and . != "..")))' "${marker}")
  fi
  (( ${#paths[@]} == 0 )) || printf '%s\0' "${paths[@]}"
}

# Caches and release-owned files inside the save paths, as anchored tar
# patterns in which * stops at a slash. Each name was read in Paper,
# Paperclip and the itzg image (docs/adr/0034-per-game-adapter.md).
game_save_excludes() {
  printf '%s\0' 'plugins/*.jar' 'plugins/.paper-remapped' 'plugins/*/libs' 'libraries' 'cache' 'versions'
}

# The non-jar subfolders of the world's mods directory: Fabric server mods
# such as LuckPerms keep their data there (ADR-0010, mods-data/).
game_mod_data_paths() {
  local mods_dir="$1"
  [[ -d "${mods_dir}" && ! -L "${mods_dir}" ]] || return 0
  find "${mods_dir}" -mindepth 1 -maxdepth 1 -type d -printf '%f\0' | sort -z
}

game_save_sentinel() {
  local data_dir="$1" _world_name="$2"
  [[ -f "${data_dir}/${MINECRAFT_LEVEL_NAME}/level.dat" ]]
}

# Milliseconds per tick, as Forge reports it over RCON ("Overall: Mean tick
# time: 4.123 ms. Mean TPS: 20.000"). The acceptance of ADR-0054 compares this
# figure for a world alone against the same world beside a neighbour.
game_tick_time_ms() {
  local response tick_ms
  response="$(rcon forge tps)" || return 1
  tick_ms="$(sed -nE 's/^Overall: Mean tick time: ([0-9]+(\.[0-9]+)?) ms.*$/\1/p' <<<"${response}" | head -n1)"
  [[ -n "${tick_ms}" ]] || {
    printf 'error: forge tps did not report a mean tick time: %s\n' "$(tr '\n' ';' <<<"${response}")" >&2
    return 1
  }
  printf '%s\n' "${tick_ms}"
}

# Offline mode (ADR-0022) keys a player by the UUID the server derives from the
# name, Java's UUID.nameUUIDFromBytes("OfflinePlayer:" + name). A whitelist must
# carry that UUID: a lookup by name returns the account's online one, which an
# offline server never sees, and the player is turned away.
minecraft_offline_uuid() {
  local name="$1" hex byte6 byte8
  # MD5 is what the game derives the UUID with; it protects nothing here.
  hex="$(printf 'OfflinePlayer:%s' "${name}" | md5sum | cut -c1-32)" # NOSONAR
  byte6=$(( (16#${hex:12:2} & 0x0f) | 0x30 ))
  byte8=$(( (16#${hex:16:2} & 0x3f) | 0x80 ))
  hex="${hex:0:12}$(printf '%02x' "${byte6}")${hex:14:2}$(printf '%02x' "${byte8}")${hex:18:14}"
  printf '%s-%s-%s-%s-%s\n' "${hex:0:8}" "${hex:8:4}" "${hex:12:4}" "${hex:16:4}" "${hex:20:12}"
  return 0
}

# The whitelist a world's record keeps (ADR-0066), written as whitelist.json in
# its data directory: exactly these names, in place of what was there. The
# image writes the file only when WHITELIST is set, which compose never does.
game_render_whitelist() {
  local data_dir="$1" names_json="$2" entries name
  entries="[]"
  while IFS= read -r name; do
    [[ -n "${name}" ]] || continue
    [[ "${name}" =~ ^[A-Za-z0-9_]{3,16}$ ]] || {
      printf 'error: not a Minecraft name: %s\n' "${name}" >&2
      return 1
    }
    entries="$(jq -c --arg uuid "$(minecraft_offline_uuid "${name}")" --arg name "${name}" '. + [{uuid: $uuid, name: $name}]' <<<"${entries}")"
  done < <(jq -r '.[]' <<<"${names_json}")
  mkdir -p -- "${data_dir}"
  jq . <<<"${entries}" >"${data_dir}/.whitelist.json.next"
  chmod 0644 -- "${data_dir}/.whitelist.json.next"
  # The server rewrites the file when a name is added at its console.
  chown --reference="${data_dir}" -- "${data_dir}/.whitelist.json.next" 2>/dev/null || true
  mv -f -- "${data_dir}/.whitelist.json.next" "${data_dir}/whitelist.json"
  return 0
}

game_reload_whitelist() {
  rcon whitelist reload
  return $?
}

# What a verified archive must contain to count as a save of this game.
game_archive_sentinel_regex() {
  local _world_name="$1"
  printf '^%s/level\\.dat$' "${MINECRAFT_LEVEL_NAME}"
}
