#!/usr/bin/env bash

# The preset reader (ADR-0116): a schema 1 file and its schema 2 twin read as
# the same envelope and spec, every fixture passes its game's schema, and each
# rule refuses the file that breaks it.

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
fixtures="${repository_root}/server/tests/fixtures/preset"
games="${repository_root}/server/games"
scripts="${repository_root}/server/scripts"

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}

preset_jq() {
  jq -L "${scripts}" "$@"
}

game_of() {
  preset_jq -r --arg legacy_game minecraft 'include "preset"; preset_game($legacy_game) // empty' "$1"
}

# valid <file> <directory id>: the envelope, the schema 1 rules for a schema 1
# file, and no spec error against the game's schema.
valid() {
  local file="$1" id="$2" game
  game="$(game_of "${file}")"
  [[ -n "${game}" && -f "${games}/${game}/preset.schema.json" ]] || return 1
  preset_jq -e --arg id "${id}" --argjson release "$(jq -c .release "${games}/${game}/game.json")" \
    'include "preset"; preset_envelope_shape("minecraft"; $id) and (preset_v2 or preset_v1_shape($release))' \
    "${file}" >/dev/null || return 1
  [[ -z "$(preset_jq -r --argjson release "$(jq -c .release "${games}/${game}/game.json")" \
    --slurpfile schema "${games}/${game}/preset.schema.json" \
    'include "preset"; preset_spec_errors($release; $schema[0])' "${file}")" ]]
}

view() {
  local file="$1" game
  game="$(game_of "${file}")"
  preset_jq -cS --argjson release "$(jq -c .release "${games}/${game}/game.json")" \
    'include "preset"; preset_envelope("minecraft") + {spec: preset_spec($release)} | del(.icon)' "${file}"
}

# Every game with a release block has a schema, and every schema uses only the
# keywords the validator knows.
for manifest in "${games}"/*/game.json; do
  jq -e '.release | type == "object"' "${manifest}" >/dev/null || continue
  schema="$(dirname -- "${manifest}")/preset.schema.json"
  [[ -f "${schema}" ]] || fail "$(basename -- "$(dirname -- "${manifest}")") has no preset.schema.json"
  errors="$(preset_jq -r 'include "preset"; [paths(objects)] as $p | . as $root
    | $p[] | . as $path | $root | getpath($path) | select(type == "object")
    | (keys - schema_annotations - schema_keywords - ["properties", "dependentRequired"]
       | map(select(startswith("x-") | not)))[] as $key
    | select(($path | length) == 0 or ($path[-1] | IN("properties", "dependentRequired") | not))
    | select(all($path[]; tostring | (startswith("x-") or IN("examples", "default")) | not))
    | "\($path | map(tostring) | join(".")): \($key)"' "${schema}")"
  [[ -z "${errors}" ]] || fail "$(basename -- "${schema}") uses unsupported keywords: ${errors}"
done

count=0
for file in "${fixtures}"/*-v[12].json; do
  id="$(jq -r .id "${file}")"
  valid "${file}" "${id}" || fail "$(basename -- "${file}") is refused"
  count=$((count + 1))
done
[[ "${count}" -ge 10 ]] || fail "expected at least ten fixtures, found ${count}"

for v1 in "${fixtures}"/*-v1.json; do
  v2="${v1%-v1.json}-v2.json"
  [[ "$(view "${v1}")" == "$(view "${v2}")" ]] || fail "$(basename -- "${v1}") and its twin read differently"
done

# A game without a versioned loader, and a bare loader, give no loader.
for name in factorio-v1 zomboid-v1 minecraft-vanilla-v1; do
  [[ "$(view "${fixtures}/${name}.json" | jq -c '.spec | has("loader")')" == false ]] ||
    fail "a placeholder loader reached the spec of ${name}"
done

# The legacy game is the compatibility reader's only default.
[[ "$(game_of "${fixtures}/minecraft-forge-v1.json")" == minecraft ]] || fail "a schema 1 file without game is not the legacy game"
[[ -z "$(jq 'del(.game)' "${fixtures}/minecraft-vanilla-v2.json" | game_of /dev/stdin)" ]] ||
  fail "a schema 2 file without game got a default game"

scratch="$(mktemp -d)"
trap 'rm -rf -- "${scratch}"' EXIT
# refused <name> <jq edit> <fixture>: the edited fixture is invalid.
refused() {
  local name="$1" edit="$2" fixture="$3"
  jq "${edit}" "${fixtures}/${fixture}.json" >"${scratch}/${name}.json"
  if valid "${scratch}/${name}.json" "$(jq -r .id "${fixtures}/${fixture}.json")"; then fail "accepted: ${name}"; fi
}
refused no-game 'del(.game)' minecraft-vanilla-v2
refused unknown-game '.game = "quake"' minecraft-vanilla-v2
refused other-id '.id = "other"' minecraft-vanilla-v2
refused no-display-name 'del(.display_name)' minecraft-vanilla-v2
# A schema 1 file without display_name passes here; the catalog builder asks for it.
jq 'del(.display_name)' "${fixtures}/minecraft-forge-v1.json" >"${scratch}/v1-no-display-name.json"
valid "${scratch}/v1-no-display-name.json" main || fail "a schema 1 file without display_name was refused"
refused long-display-name '.display_name = ("x" * 81)' minecraft-vanilla-v2
refused top-level-field '.loader = {type: "forge", version: "1"}' minecraft-vanilla-v2
refused bad-icon '.icon = "../cog"' minecraft-vanilla-v2
refused bad-footprint '.footprint = {memory_mib: 0, cores: 1}' minecraft-vanilla-v2
refused no-spec 'del(.spec)' minecraft-vanilla-v2
refused no-version 'del(.spec.version)' minecraft-vanilla-v2
refused vanilla-loader '.spec.loader = {type: "vanilla", version: "1.21.4"}' minecraft-vanilla-v2
refused unversioned-loader '.spec.loader = {type: "forge"}' minecraft-forge-v2
refused unknown-spec-field '.spec.minecraft_version = "1.20.1"' minecraft-forge-v2
refused side-lists-on-modpack '.spec.mods.resolver = "curseforge-modpack"' minecraft-forge-v2
refused addons-without-modpack 'del(.spec.mods.resolver)' minecraft-modpack-v2
refused addons-without-loader 'del(.spec.loader)' minecraft-modpack-v2
refused factorio-loader '.spec.loader = {type: "factorio", version: "2.0.77"}' factorio-v2
refused factorio-no-runtime 'del(.spec.runtime_image)' factorio-v2
refused factorio-mutable-runtime '.spec.runtime_image = "factorio:latest"' factorio-v2
refused zomboid-mods '.spec.mods = {source: "extras/workshop.txt"}' zomboid-v2
refused v1-loader-of-another-game '.loader.type = "forge"' factorio-v1
refused v1-unknown-resolver '.mods.resolver = "github"' minecraft-forge-v1

# The validator refuses a schema keyword it does not know, rather than skip it.
[[ -n "$(jq -n '{a: 1}' | preset_jq -r 'include "preset"; schema_errors({type: "object", patternProperties: {}}; "spec")')" ]] ||
  fail "an unknown schema keyword was skipped"

printf 'preset reader: %d fixtures\n' "${count}"
