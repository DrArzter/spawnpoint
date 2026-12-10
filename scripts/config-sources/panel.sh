#!/usr/bin/env bash

# Console preset adapter (ADR-0116 section 4). The API wrote one preset file
# under preset-sources/panel/<game>/<id>/<digest>.json, where the digest is the
# SHA-256 of its bytes. CodeBuild checks that the key, the bytes and the file's
# own game and id agree, then materializes the same inert profiles/ tree as the
# GitHub adapter. Nothing in the file is executed.

materialize_preset_source() {
  local workspace="$1"
  local game id digest file

  [[ "${CONFIG_REPOSITORY_URL:-}" == "panel" ]] || {
    printf 'error: a console preset names its origin as panel\n' >&2
    return 1
  }
  [[ "${CONFIG_SOURCE_KEY:-}" =~ ^preset-sources/panel/([a-z0-9][a-z0-9-]{0,31})/([a-z0-9][a-z0-9-]{0,31})/([0-9a-f]{64})\.json$ ]] || {
    printf 'error: invalid console preset key: %s\n' "${CONFIG_SOURCE_KEY:-}" >&2
    return 1
  }
  game="${BASH_REMATCH[1]}"
  id="${BASH_REMATCH[2]}"
  digest="${BASH_REMATCH[3]}"
  [[ "${CONFIG_COMMIT:-}" == "${digest}" && "${CONFIG_SOURCE_SHA256:-}" == "${digest}" ]] || {
    printf 'error: the console preset revision and digest must match its key\n' >&2
    return 1
  }

  file="${workspace}/panel-preset.json"
  aws s3api get-object --bucket "${RELEASE_BUCKET}" --key "${CONFIG_SOURCE_KEY}" "${file}" >/dev/null
  printf '%s  %s\n' "${digest}" "${file}" | sha256sum -c - >/dev/null
  jq -e --arg game "${game}" --arg id "${id}" \
    'type == "object" and .schema_version == 2 and .game == $game and .id == $id' "${file}" >/dev/null || {
    printf 'error: the console preset does not name the game and id of its key\n' >&2
    return 1
  }

  CONFIG_CHECKOUT="${workspace}/config"
  mkdir -p -- "${CONFIG_CHECKOUT}/profiles/${id}"
  cp -- "${file}" "${CONFIG_CHECKOUT}/profiles/${id}/profile.json"

  export CONFIG_SOURCE_ORIGIN="panel"
  export CONFIG_SOURCE_REVISION="${digest}"
}
