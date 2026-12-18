#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=_profiles.sh
source "${SCRIPT_DIR}/_profiles.sh"

# How long a builder step took, for the build log. stderr keeps the result
# lines on stdout parseable; the first call counts from the script's start.
step_timing() {
  local now="${SECONDS}"
  printf 'timing step=%s seconds=%s\n' "$1" "$(( now - ${STEP_TIMING_MARK:-0} ))" >&2
  STEP_TIMING_MARK="${now}"
}

usage() {
  cat >&2 <<'EOF'
usage: resolve-profile-mods.sh <profile-directory> <new-output-directory>

The profile's game (ADR-0034) owns its resolvers: mods.resolver, else the game's release.resolver, runs
server/games/<game>/resolvers/<resolver>.sh <list> <new-output-directory> with RESOLVE_GAME_VERSION,
RESOLVE_LOADER_TYPE and RESOLVE_LOADER_VERSION set. It writes mods/ and may write overrides/ and client.zip. Each
resolver reads its own credentials from the environment (server/games/README.md).

A profile may add mods.server_only and mods.client_only (ADR-0069): lists in the same format, resolved by the same
resolver. The server gets source plus server_only in the output directory; players get source plus client_only,
written beside it as client-mods/.

A profile may add mods.addons (ADR-0077) when its game has server/games/<game>/release/add-addons.sh. It merges the
addons into the stage; the client side is written beside the output as addons/ (and client-mods/ for client-only
addons) for build-profile-release.sh to add to the client pack.

The output path must not exist. Downloads happen in a sibling staging directory and become visible only after every
download succeeds. An empty-mod profile creates an empty output without contacting any mod source.
EOF
}

[[ $# -eq 2 ]] || {
  usage
  exit 2
}

for command in git jq realpath; do
  command -v "${command}" >/dev/null 2>&1 || {
    printf 'error: required command not found: %s\n' "${command}" >&2
    exit 1
  }
done

profile_directory="$(realpath -e -- "$1")"
output_directory="$(realpath -m -- "$2")"
output_parent="$(dirname -- "${output_directory}")"
profile="${profile_directory}/profile.json"

[[ -f "${profile}" && ! -L "${profile}" ]] || {
  printf 'error: profile.json must be a regular non-symlink file: %s\n' "${profile}" >&2
  exit 1
}
[[ ! -e "${output_directory}" && ! -L "${output_directory}" ]] || {
  printf 'error: immutable resolver output already exists: %s\n' "${output_directory}" >&2
  exit 1
}
mkdir -p -- "${output_parent}"
[[ -d "${output_parent}" && ! -L "${output_parent}" ]] || {
  printf 'error: output parent must be a regular directory\n' >&2
  exit 1
}

git_root="$(git -C "${profile_directory}" rev-parse --show-toplevel)"
profile_relative="$(realpath --relative-to="${git_root}" -- "${profile_directory}")"
[[ -z "$(git -C "${git_root}" status --porcelain --untracked-files=all -- "${profile_relative}")" ]] || {
  printf 'error: source profile has uncommitted changes: %s\n' "${profile_relative}" >&2
  exit 1
}

game="$(profile_game "${profile}")"
profile_game_facts "${game}"
validate_profile_metadata "${profile}"
spec="$(profile_spec "${profile}")"

profile_id="$(jq -r '.id' "${profile}")"
[[ "${profile_id}" == "$(basename -- "${profile_directory}")" ]] || {
  printf 'error: profile id must match its directory name\n' >&2
  exit 1
}
game_version="$(jq -r '.version' <<<"${spec}")"
loader_type="$(jq -r --arg bare "${PROFILE_BARE_LOADER_TYPE}" '.loader.type // $bare' <<<"${spec}")"
loader_version="$(jq -r '.loader.version // empty' <<<"${spec}")"
mods_source="$(jq -r '.mods.source // empty' <<<"${spec}")"
mods_resolver="$(jq -r '.mods.resolver // empty' <<<"${spec}")"
[[ -n "${mods_resolver}" ]] || mods_resolver="${PROFILE_RESOLVER}"
server_only_list="$(jq -r '.mods.server_only // empty' <<<"${spec}")"
client_only_list="$(jq -r '.mods.client_only // empty' <<<"${spec}")"
addons_list="$(jq -r '.mods.addons // empty' <<<"${spec}")"
addon_count=0

stage="$(mktemp -d "${output_parent}/.$(basename -- "${output_directory}").stage.XXXXXXXX")"
download_stage="${stage}/download"
resolved_stage="${stage}/resolved"
mkdir -p -- "${resolved_stage}"
cleanup() {
  if [[ -n "${stage:-}" && "$(dirname -- "${stage}")" == "${output_parent}" ]]; then
    rm -rf -- "${stage}"
  fi
  if [[ "${sidecars_moved:-false}" == true ]]; then
    rm -rf -- "${output_parent}/overrides" "${output_parent}/client.zip" "${output_parent}/client-mods" "${output_parent}/addons"
  fi
}
trap cleanup EXIT

# A list the profile names, as a path inside the profile: never a symlink, never
# outside it.
checked_list() {
  local relative="$1" candidate file
  candidate="${profile_directory}/${relative}"
  [[ ! -L "${candidate}" ]] || {
    printf 'error: profile mod list must not be a symlink: %s\n' "${candidate}" >&2
    exit 1
  }
  file="$(realpath -e -- "${candidate}")"
  [[ "${file}" == "${profile_directory}/"* && -f "${file}" ]] || {
    printf 'error: profile mod list is missing or unsafe: %s\n' "${file}" >&2
    exit 1
  }
  realpath --relative-to="${profile_directory}" -- "${file}"
}

# The game's resolver for this profile; one script per resolver its manifest declares.
resolver_script="${SCRIPT_DIR}/../games/${game}/resolvers/${mods_resolver}.sh"

# Runs the resolver on one list of the profile into a new directory.
run_resolver() {
  local list="$1" target="$2"
  [[ -f "${resolver_script}" ]] || {
    printf 'error: %s has no resolver %s: %s is missing from this bundle\n' "${game}" "${mods_resolver}" "${resolver_script}" >&2
    exit 1
  }
  RESOLVE_GAME_VERSION="${game_version}" \
  RESOLVE_LOADER_TYPE="${loader_type}" \
  RESOLVE_LOADER_VERSION="${loader_version}" \
    bash "${resolver_script}" "${profile_directory}/${list}" "${target}" >&2
}

# Adds one side list's resolved mods to a set. A file both already carry with
# the same bytes is a shared dependency and stays once; the same name with other
# bytes is two different mods, which no folder can hold.
merge_side_list() {
  local label="$1" from="$2" into="$3" mod filename added=0
  [[ -d "${from}" && ! -L "${from}" ]] || {
    printf 'error: the %s list did not produce its mods directory\n' "${label}" >&2
    exit 1
  }
  while IFS= read -r -d '' mod; do
    filename="$(basename -- "${mod}")"
    if [[ -e "${into}/${filename}" ]]; then
      [[ "$(sha256sum -- "${mod}" | awk '{print $1}')" == "$(sha256sum -- "${into}/${filename}" | awk '{print $1}')" ]] || {
        printf 'error: the %s list resolves %s to other bytes than the mods it joins\n' "${label}" "${filename}" >&2
        exit 1
      }
      continue
    fi
    mv -- "${mod}" "${into}/${filename}"
    added=$((added + 1))
  done < <(find "${from}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" -print0)
  (( added > 0 )) || {
    printf 'error: the %s list adds no mod the set does not already have\n' "${label}" >&2
    exit 1
  }
}

# Addons on top of the resolved set (ADR-0077), by the game's own step.
add_addons() {
  local step="${SCRIPT_DIR}/../games/${game}/release/add-addons.sh" result
  [[ -f "${step}" ]] || {
    printf 'error: %s takes no addons: %s is missing from this bundle\n' "${game}" "${step}" >&2
    exit 1
  }
  result="$(RESOLVE_GAME_VERSION="${game_version}" RESOLVE_LOADER_TYPE="${loader_type}" \
    bash "${step}" "${profile_directory}/${addons_list}" "${profile_directory}" "${stage}")"
  addon_count="$(sed -n 's/^addons=//p' <<<"${result}")"
  [[ "${addon_count}" =~ ^[0-9]+$ ]] || {
    printf 'error: the addons step reported no count\n' >&2
    exit 1
  }
}

if [[ -n "${mods_source}" ]]; then
  mods_source="$(checked_list "${mods_source}")"
  [[ -z "${server_only_list}" ]] || server_only_list="$(checked_list "${server_only_list}")"
  [[ -z "${client_only_list}" ]] || client_only_list="$(checked_list "${client_only_list}")"
  [[ -z "${addons_list}" ]] || addons_list="$(checked_list "${addons_list}")"

  run_resolver "${mods_source}" "${download_stage}"
  step_timing resolve
  [[ -z "${addons_list}" ]] || add_addons

  # Every resolver writes into <stage>/mods, whatever its transport.
  downloaded_mods="${download_stage}/mods"
  [[ -d "${downloaded_mods}" && ! -L "${downloaded_mods}" ]] || {
    printf 'error: the %s resolver did not produce its mods directory\n' "${mods_resolver}" >&2
    exit 1
  }
  while IFS= read -r -d '' mod; do
    filename="$(basename -- "${mod}")"
    [[ ! -e "${resolved_stage}/${filename}" ]] || {
      printf 'error: resolver produced a duplicate filename: %s\n' "${filename}" >&2
      exit 1
    }
    mv -- "${mod}" "${resolved_stage}/${filename}"
  done < <(find "${downloaded_mods}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" -print0)

  mod_count="$(find "${resolved_stage}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" | wc -l)"
  (( mod_count > 0 )) || {
    printf 'error: %s resolution produced zero %s files for %s\n' \
      "${mods_resolver}" "${PROFILE_MOD_EXTENSION}" "${profile_id}" >&2
    exit 1
  }

  # Side lists (ADR-0069): players get every mod both sides share plus their
  # own; the server gets its own on top. Validation admitted them for
  # CurseForge files only.
  client_mod_count=0
  if [[ -d "${stage}/client-mods" && -n "${addons_list}" ]]; then
    client_mod_count="$(find "${stage}/client-mods" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" | wc -l)"
    [[ ! -e "${output_parent}/client-mods" && ! -L "${output_parent}/client-mods" ]] || {
      printf 'error: immutable resolver client mods already exist: %s\n' "${output_parent}/client-mods" >&2
      exit 1
    }
    mv -- "${stage}/client-mods" "${output_parent}/client-mods"
    sidecars_moved=true
  fi
  if [[ -n "${server_only_list}${client_only_list}" ]]; then
    client_stage="${stage}/client-mods"
    mkdir -p -- "${client_stage}"
    find "${resolved_stage}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" -exec cp -p -- {} "${client_stage}/" \;
    if [[ -n "${server_only_list}" ]]; then
      run_resolver "${server_only_list}" "${stage}/server-only"
      merge_side_list server_only "${stage}/server-only/mods" "${resolved_stage}"
      mod_count="$(find "${resolved_stage}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" | wc -l)"
    fi
    if [[ -n "${client_only_list}" ]]; then
      run_resolver "${client_only_list}" "${stage}/client-only"
      merge_side_list client_only "${stage}/client-only/mods" "${client_stage}"
    fi
    client_mod_count="$(find "${client_stage}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" | wc -l)"
    [[ ! -e "${output_parent}/client-mods" && ! -L "${output_parent}/client-mods" ]] || {
      printf 'error: immutable resolver client mods already exist: %s\n' "${output_parent}/client-mods" >&2
      exit 1
    }
    mv -- "${client_stage}" "${output_parent}/client-mods"
    sidecars_moved=true
  fi

  # What a resolver may write beside mods/: the server's overrides and the
  # players' client.zip, or with addons the addons/ sidecar in its place.
  overrides_source="${download_stage}/overrides"
  client_source="${download_stage}/client.zip"
  for sidecar in "${overrides_source}" "${client_source}" "${stage}/addons"; do
    [[ ! -L "${sidecar}" ]] || {
      printf 'error: the %s resolver produced a symlink: %s\n' "${mods_resolver}" "${sidecar}" >&2
      exit 1
    }
  done
  if [[ -d "${overrides_source}" ]]; then
    [[ ! -e "${output_parent}/overrides" && ! -L "${output_parent}/overrides" ]] || {
      printf 'error: immutable resolver overrides already exist: %s\n' "${output_parent}/overrides" >&2
      exit 1
    }
    mv -- "${overrides_source}" "${output_parent}/overrides"
    sidecars_moved=true
  fi
  if [[ -d "${stage}/addons" ]]; then
    # The client pack is built with the release version (build-profile-release.sh).
    [[ ! -e "${output_parent}/addons" && ! -L "${output_parent}/addons" ]] || {
      printf 'error: immutable resolver addons already exist: %s\n' "${output_parent}/addons" >&2
      exit 1
    }
    mv -- "${stage}/addons" "${output_parent}/addons"
    sidecars_moved=true
  elif [[ -f "${client_source}" ]]; then
    [[ ! -e "${output_parent}/client.zip" && ! -L "${output_parent}/client.zip" ]] || {
      printf 'error: immutable resolver client pack already exists: %s\n' "${output_parent}/client.zip" >&2
      exit 1
    }
    mv -- "${client_source}" "${output_parent}/client.zip"
    sidecars_moved=true
  fi
else
  mod_count=0
  client_mod_count=0
fi

if find "${resolved_stage}" -mindepth 1 -maxdepth 1 \( -type l -o ! -type f \) -print -quit | grep -q .; then
  printf 'error: resolver produced an unsafe filesystem entry\n' >&2
  exit 1
fi

total_bytes="$(find "${resolved_stage}" -maxdepth 1 -type f -name "*.${PROFILE_MOD_EXTENSION}" -printf '%s\n' | awk '{sum += $1} END {print sum + 0}')"
mv -T -- "${resolved_stage}" "${output_directory}"
rm -rf -- "${stage}"
stage=""
sidecars_moved=false
trap - EXIT

printf 'result=resolved\n'
printf 'profile_id=%s\n' "${profile_id}"
printf 'game=%s\n' "${game}"
printf 'mods=%s\n' "${mod_count}"
printf 'client_mods=%s\n' "${client_mod_count}"
printf 'addons=%s\n' "${addon_count}"
printf 'bytes=%s\n' "${total_bytes}"
printf 'output=%s\n' "${output_directory}"
