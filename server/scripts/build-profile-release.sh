#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=_profiles.sh
source "${SCRIPT_DIR}/_profiles.sh"

usage() {
  cat >&2 <<'EOF'
usage: build-profile-release.sh <profile-directory> <release> <resolved-mods-directory> <output-manifest>

The profile must belong to a clean Git checkout, or PROFILE_SOURCE_REPOSITORY and PROFILE_SOURCE_COMMIT must identify
its verified Git snapshot. Its origin URL, full commit and profile ID are embedded in the release manifest. A profile
with mods.source=null requires an empty resolved mod directory. The profile's game
(ADR-0034) selects the version field, the loader contract and the mod extension; absence means the legacy game (ADR-0089).
A profile with mods.addons (ADR-0077) needs the resolver's addons/ beside the mods: this step adds them to the client
pack, whose version becomes <upstream>+<release>, and records them in client.addons and mod_index.
EOF
}

[[ $# -eq 4 ]] || {
  usage
  exit 2
}

for command in jq realpath; do
  command -v "${command}" >/dev/null 2>&1 || {
    printf 'error: required command not found: %s\n' "${command}" >&2
    exit 1
  }
done

profile_directory="$(realpath -e -- "$1")"
release="$2"
resolved_mods_directory="$(realpath -e -- "$3")"
output_manifest="$(realpath -m -- "$4")"
profile="${profile_directory}/profile.json"

[[ -f "${profile}" && ! -L "${profile}" ]] || {
  printf 'error: profile.json must be a regular non-symlink file: %s\n' "${profile}" >&2
  exit 1
}
[[ -d "${resolved_mods_directory}" && ! -L "${resolved_mods_directory}" ]] || {
  printf 'error: resolved mods must be a regular directory: %s\n' "${resolved_mods_directory}" >&2
  exit 1
}

profile_source_kind="${PROFILE_SOURCE_KIND:-github-snapshot}"
if [[ "${profile_source_kind}" == panel ]]; then
  # A console preset (ADR-0116): its origin is the console, its revision its digest.
  [[ "${PROFILE_SOURCE_REPOSITORY:-}" == panel && "${PROFILE_SOURCE_COMMIT:-}" =~ ^[0-9a-f]{64}$ ]] || {
    printf 'error: a console preset source requires origin panel and its digest\n' >&2
    exit 1
  }
  profile_repository="${PROFILE_SOURCE_REPOSITORY}"
  profile_commit="${PROFILE_SOURCE_COMMIT}"
elif [[ "${profile_source_kind}" != github-snapshot ]]; then
  printf 'error: unsupported preset source kind: %s\n' "${profile_source_kind}" >&2
  exit 1
elif [[ -n "${PROFILE_SOURCE_REPOSITORY:-}" || -n "${PROFILE_SOURCE_COMMIT:-}" ]]; then
  [[ -n "${PROFILE_SOURCE_REPOSITORY:-}" && "${PROFILE_SOURCE_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]] || {
    printf 'error: verified snapshot source requires repository and full commit\n' >&2
    exit 1
  }
  profile_repository="${PROFILE_SOURCE_REPOSITORY}"
  profile_commit="${PROFILE_SOURCE_COMMIT}"
else
  command -v git >/dev/null 2>&1 || {
    printf 'error: required command not found: git\n' >&2
    exit 1
  }
  git_root="$(git -C "${profile_directory}" rev-parse --show-toplevel)"
  profile_relative="$(realpath --relative-to="${git_root}" -- "${profile_directory}")"
  [[ "${profile_relative}" != .. && "${profile_relative}" != ../* ]] || {
    printf 'error: profile directory is outside its Git checkout\n' >&2
    exit 1
  }
  [[ -z "$(git -C "${git_root}" status --porcelain --untracked-files=all -- "${profile_relative}")" ]] || {
    printf 'error: source profile has uncommitted changes: %s\n' "${profile_relative}" >&2
    exit 1
  }
  profile_commit="$(git -C "${git_root}" rev-parse HEAD)"
  profile_repository="$(git -C "${git_root}" remote get-url origin)"
fi
profile_id="$(jq -er '.id' "${profile}")"
[[ "${profile_id}" == "$(basename -- "${profile_directory}")" ]] || {
  printf 'error: profile id must match its directory name\n' >&2
  exit 1
}

game="$(profile_game "${profile}")"
profile_game_facts "${game}"
validate_profile_metadata "${profile}"
spec="$(profile_spec "${profile}")"

mods_source="$(jq -r '.mods.source // empty' <<<"${spec}")"
mod_count="$(find "${resolved_mods_directory}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" | wc -l)"
if [[ -n "${mods_source}" ]]; then
  [[ -f "${profile_directory}/${mods_source}" ]] || {
    printf 'error: profile mod source does not exist: %s\n' "${mods_source}" >&2
    exit 1
  }
  (( mod_count > 0 )) || {
    printf 'error: modded profile %s resolved to zero %s files\n' "${profile_id}" "${PROFILE_MOD_EXTENSION}" >&2
    exit 1
  }
else
  (( mod_count == 0 )) || {
    printf 'error: empty-mod profile %s received %s resolved files\n' "${profile_id}" "${mod_count}" >&2
    exit 1
  }
fi

game_version="$(jq -r '.version' <<<"${spec}")"
runtime_image="$(jq -r '.runtime_image // empty' <<<"${spec}")"
# A spec without an image takes the one its game's schema names for the version, pinned now (ADR-0116).
runtime_image_template="$(jq -r '.properties.runtime_image["x-runtime-image"] // empty' "${PRESET_SCHEMA_FILE}")"
if [[ -z "${runtime_image}" && -n "${runtime_image_template}" ]]; then
  [[ "${game_version}" =~ ^[A-Za-z0-9._-]+$ ]] || {
    printf 'error: cannot name an image tag from the version: %s\n' "${game_version}" >&2
    exit 1
  }
  runtime_image="$("${SCRIPT_DIR}/pin-runtime-image.sh" "${runtime_image_template//\{version\}/${game_version}}")"
fi
loader_type="$(jq -r --arg bare "${PROFILE_BARE_LOADER_TYPE}" '.loader.type // $bare' <<<"${spec}")"
payload_root="$(dirname -- "${resolved_mods_directory}")"
overrides_directory=""
client_pack=""
client_mods_directory=""
[[ ! -d "${payload_root}/overrides" ]] || overrides_directory="${payload_root}/overrides"
[[ ! -f "${payload_root}/client.zip" ]] || client_pack="${payload_root}/client.zip"
[[ ! -d "${payload_root}/client-mods" ]] || client_mods_directory="${payload_root}/client-mods"
client_addons=""
client_addons_directory=""
mod_index=""
addons_directory="${payload_root}/addons"
if [[ -n "$(jq -r '.mods.addons // empty' <<<"${spec}")" ]]; then
  [[ -d "${addons_directory}" && ! -L "${addons_directory}" && -f "${addons_directory}/addons-lock.json" ]] || {
    printf 'error: profile %s declares addons but the resolver produced no addons directory\n' "${profile_id}" >&2
    exit 1
  }
  [[ -z "${client_pack}" ]] || {
    printf 'error: immutable client pack already exists: %s\n' "${client_pack}" >&2
    exit 1
  }
  client_pack="${payload_root}/client.zip"
  # The game that took the addons builds its pack with them (server/games/README.md).
  extend_pack="${SCRIPT_DIR}/../games/${game}/release/extend-client-pack.sh"
  [[ -f "${extend_pack}" ]] || {
    printf 'error: %s takes addons but has no %s\n' "${game}" "${extend_pack}" >&2
    exit 1
  }
  bash "${extend_pack}" "${addons_directory}/upstream-client.zip" "${addons_directory}/client" \
    "${addons_directory}/addons-lock.json" "${release}" "${client_pack}" >&2
  client_addons="${addons_directory}/addons-lock.json"
  mod_index="${addons_directory}/mod-index.json"
  # Client-only addons are the only players' files apart from the pack.
  if jq -e 'any(.mods[]; .side == "client")' "${client_addons}" >/dev/null; then
    [[ -n "${client_mods_directory}" ]] || {
      printf 'error: profile %s has client addons but the resolver produced no client-mods\n' "${profile_id}" >&2
      exit 1
    }
    client_addons_directory="${client_mods_directory}"
  else
    [[ -z "${client_mods_directory}" ]] || {
      printf 'error: profile %s has no client addons but client-mods exists\n' "${profile_id}" >&2
      exit 1
    }
  fi
  client_mods_directory=""
else
  [[ ! -e "${addons_directory}" ]] || {
    printf 'error: profile %s declares no addons but addons exists\n' "${profile_id}" >&2
    exit 1
  }
fi
# Players' own mod set exists exactly when the profile declares a side list
# (ADR-0069); either without the other is a resolver output from another profile.
side_lists="$(jq -r '[.mods.server_only, .mods.client_only] | map(select(. != null)) | length' <<<"${spec}")"
if (( side_lists > 0 )); then
  [[ -n "${client_mods_directory}" ]] || {
    printf 'error: profile %s declares side lists but the resolver produced no client-mods\n' "${profile_id}" >&2
    exit 1
  }
else
  [[ -z "${client_mods_directory}" ]] || {
    printf 'error: profile %s declares no side lists but client-mods exists\n' "${profile_id}" >&2
    exit 1
  }
fi
# A spec without a loader runs on the bare loader or the game itself, which
# the game's own version versions; the manifest records no loader for it.
loader_version="$(jq -r --arg game_version "${game_version}" '.loader.version // $game_version' <<<"${spec}")"

# Where the resolver fetched the mods, for the manifest's descriptive source field.
mod_source=""
mods_resolver="$(jq -r '.mods.resolver // empty' <<<"${spec}")"
case "${mods_resolver:-${PROFILE_RESOLVER}}" in
  curseforge-files | curseforge-modpack) mod_source="curseforge" ;;
  *) ;; # another resolver names no source
esac
[[ -n "${mods_source}" ]] || mod_source=""

RELEASE_GAME="${game}" \
RELEASE_PROFILE_ID="${profile_id}" \
RELEASE_PROFILE_SOURCE_KIND="${profile_source_kind}" \
RELEASE_PROFILE_REPOSITORY="${profile_repository}" \
RELEASE_PROFILE_COMMIT="${profile_commit}" \
RELEASE_RUNTIME_IMAGE="${runtime_image}" \
RELEASE_LOADER_TYPE="${loader_type}" \
RELEASE_SERVER_OVERRIDES_DIR="${overrides_directory}" \
RELEASE_CLIENT_PACK="${client_pack}" \
RELEASE_CLIENT_MODS_DIR="${client_mods_directory}" \
RELEASE_CLIENT_ADDONS="${client_addons}" \
RELEASE_CLIENT_ADDONS_DIR="${client_addons_directory}" \
RELEASE_MOD_INDEX="${mod_index}" \
RELEASE_MOD_SOURCE="${mod_source}" \
  "${SCRIPT_DIR}/build-release-manifest.sh" \
    "${release}" \
    "${game_version}" \
    "${loader_version}" \
    "${resolved_mods_directory}" \
    "${output_manifest}"

printf 'profile_id=%s\n' "${profile_id}"
printf 'game=%s\n' "${game}"
printf 'profile_commit=%s\n' "${profile_commit}"
