#!/usr/bin/env bash

# A preset file (profile.json) and its game's facts (ADR-0034, ADR-0116). The
# file is read through the preset reader, lambdas/src/domain/preset-reader.ts,
# by the builder CLI: an envelope the platform reads and the game's spec, which
# its module's preset.schema.json describes. Schema 1 files are read by that
# reader's compatibility branch; there a file without `game` is the legacy game
# (ADR-0089), and nowhere else.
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
# The builders' rules in TypeScript (lambdas/tools/builder-cli.ts). The
# release builder source carries the bundle at the same path; elsewhere
# `npm run build` in lambdas/ writes it.
BUILDER_CLI="${BUILDER_CLI:-$(cd -- "${PRESET_LIBRARY}/../.." && pwd)/lambdas/dist/builder-cli/builder-cli.mjs}"

profile_game() {
  local profile="$1"
  node "${BUILDER_CLI}" preset-game "profile=${profile}" "legacy_game=${LEGACY_GAME_ID}" | sed -n 's/^game=//p'
}

profile_game_facts() {
  local game="$1" manifest
  manifest="$(game_manifest_file "${game}")" || exit 1
  jq -e '.release | type == "object"' "${manifest}" >/dev/null 2>&1 || {
    printf 'error: unsupported profile game: %s\n' "${game}" >&2
    exit 1
  }
  PROFILE_GAME_MANIFEST="${manifest}"
  PRESET_SCHEMA_FILE="$(dirname -- "${manifest}")/preset.schema.json"
  [[ -f "${PRESET_SCHEMA_FILE}" ]] || {
    printf 'error: game %s declares no preset schema\n' "${game}" >&2
    exit 1
  }
  PROFILE_LOADER_VERSIONED="$(jq -r '.release.loader_versioned' "${manifest}")"
  PROFILE_MOD_EXTENSION="$(jq -r '.release.mod_extension' "${manifest}")"
  PROFILE_RESOLVER="$(jq -r '.release.resolver' "${manifest}")"
  # The loader a spec without one runs on: the bare loader, or the game itself.
  PROFILE_BARE_LOADER_TYPE="$(jq -r '.release.bare_loader_types[0] // .release.default_loader_type' "${manifest}")"
}

# The envelope, the schema 1 rules for a schema 1 file, and the spec against
# the game's schema. Each spec error is printed before the refusal.
validate_profile_metadata() {
  local profile="$1"
  node "${BUILDER_CLI}" check-preset "profile=${profile}" "directory=$(basename -- "$(dirname -- "${profile}")")" \
    "legacy_game=${LEGACY_GAME_ID}" "game_manifest=${PROFILE_GAME_MANIFEST}" "schema=${PRESET_SCHEMA_FILE}" >/dev/null || {
    printf 'error: unsupported or invalid profile metadata: %s\n' "${profile}" >&2
    exit 1
  }
}

# The game's spec as compact JSON, from either schema.
profile_spec() {
  local profile="$1" spec_file
  spec_file="$(mktemp)"
  node "${BUILDER_CLI}" preset-spec "profile=${profile}" "game_manifest=${PROFILE_GAME_MANIFEST}" "out=${spec_file}" >/dev/null || {
    rm -f -- "${spec_file}"
    exit 1
  }
  cat -- "${spec_file}"
  rm -f -- "${spec_file}"
}
