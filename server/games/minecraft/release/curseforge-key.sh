#!/usr/bin/env bash
# shellcheck shell=bash

# The CurseForge API key, for the module's resolvers. CF_API_KEY wins; else the
# one CF_API_KEY line of PROFILE_ENV_FILE, quotes removed. Nothing else is read
# from that file. Needs die from server/scripts/_common.sh.
curseforge_api_key() {
  local env_file key
  if [[ -z "${CF_API_KEY:-}" && -n "${PROFILE_ENV_FILE:-}" ]]; then
    env_file="$(realpath -e -- "${PROFILE_ENV_FILE}")"
    [[ -f "${env_file}" && ! -L "${env_file}" ]] || die "PROFILE_ENV_FILE must be a regular non-symlink file"
    key="$(awk -F= '$1 == "CF_API_KEY" { print substr($0, index($0, "=") + 1); found = 1; exit } END { if (!found) exit 1 }' "${env_file}")" ||
      die "PROFILE_ENV_FILE does not contain CF_API_KEY"
    key="${key%$'\r'}"
    if [[ "${key}" == \'*\' && "${key}" == *\' ]]; then
      key="${key:1:${#key}-2}"
    elif [[ "${key}" == \"*\" && "${key}" == *\" ]]; then
      key="${key:1:${#key}-2}"
    fi
    CF_API_KEY="${key}"
  fi
  [[ -n "${CF_API_KEY:-}" ]] || die "CF_API_KEY or PROFILE_ENV_FILE is required"
  export CF_API_KEY
}
