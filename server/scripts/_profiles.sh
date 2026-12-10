#!/usr/bin/env bash

# A preset file (profile.json) and its game's facts (ADR-0034, ADR-0116). The
# file is read through the preset reader, preset.jq: an envelope the platform
# reads and the game's spec, which its module's preset.schema.json describes.
# Schema 1 files are read by that reader's compatibility branch; there a file
# without `game` is the legacy game (ADR-0089), and nowhere else.
#
# The facts come from the game's manifest (server/games/<id>/game.json,
# ADR-0088), never from sourcing its module: these scripts also run inside the
# CodeBuild release bundle, which carries the manifests but not the modules.
#
# shellcheck shell=bash
# shellcheck disable=SC2034  # the PROFILE_* variables are this library's interface, read by its sourcers

# shellcheck source=../games/_legacy-game.sh
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/../games/_legacy-game.sh"
# shellcheck source=../games/_manifest.sh
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/../games/_manifest.sh"

PRESET_LIBRARY="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PRESET='include "preset";'
# The builders' rules in TypeScript (lambdas/tools/builder-cli.ts). The
# release builder source carries the bundle at the same path; elsewhere
# `npm run build` in lambdas/ writes it.
BUILDER_CLI="${BUILDER_CLI:-$(cd -- "${PRESET_LIBRARY}/../.." && pwd)/lambdas/dist/builder-cli/builder-cli.mjs}"

preset_jq() {
  jq -L "${PRESET_LIBRARY}" "$@"
}

profile_game() {
  preset_jq -r --arg legacy_game "${LEGACY_GAME_ID}" "${PRESET} preset_game(\$legacy_game) // empty" "$1"
}

profile_game_facts() {
  local game="$1" manifest
  manifest="$(game_manifest_file "${game}")" || exit 1
  jq -e '.release | type == "object"' "${manifest}" >/dev/null 2>&1 || {
    printf 'error: unsupported profile game: %s\n' "${game}" >&2
    exit 1
  }
  PRESET_SCHEMA_FILE="$(dirname -- "${manifest}")/preset.schema.json"
  [[ -f "${PRESET_SCHEMA_FILE}" ]] || {
    printf 'error: game %s declares no preset schema\n' "${game}" >&2
    exit 1
  }
  PROFILE_RELEASE="$(jq -c '.release' "${manifest}")"
  PROFILE_LOADER_VERSIONED="$(jq -r '.release.loader_versioned' "${manifest}")"
  PROFILE_MOD_EXTENSION="$(jq -r '.release.mod_extension' "${manifest}")"
  PROFILE_RESOLVER="$(jq -r '.release.resolver' "${manifest}")"
  # The loader a spec without one runs on: the bare loader, or the game itself.
  PROFILE_BARE_LOADER_TYPE="$(jq -r '.release.bare_loader_types[0] // .release.default_loader_type' "${manifest}")"
}

# The envelope, the schema 1 rules for a schema 1 file, and the spec against
# the game's schema. Each spec error is printed before the refusal.
validate_profile_metadata() {
  local profile="$1" directory_id spec_file
  directory_id="$(basename -- "$(dirname -- "${profile}")")"
  preset_jq -e --arg legacy_game "${LEGACY_GAME_ID}" --arg id "${directory_id}" --argjson release "${PROFILE_RELEASE}" \
    "${PRESET}"' preset_envelope_shape($legacy_game; $id) and (preset_v2 or preset_v1_shape($release))' \
    "${profile}" >/dev/null || {
    printf 'error: unsupported or invalid profile metadata: %s\n' "${profile}" >&2
    exit 1
  }
  spec_file="$(mktemp)"
  profile_spec "${profile}" >"${spec_file}" || exit 1
  node "${BUILDER_CLI}" spec-errors "${spec_file}" "${PRESET_SCHEMA_FILE}" >/dev/null || {
    rm -f -- "${spec_file}"
    printf 'error: unsupported or invalid profile metadata: %s\n' "${profile}" >&2
    exit 1
  }
  rm -f -- "${spec_file}"
}

# The game's spec as compact JSON, from either schema.
profile_spec() {
  preset_jq -c --argjson release "${PROFILE_RELEASE}" "${PRESET} preset_spec(\$release)" "$1"
}
