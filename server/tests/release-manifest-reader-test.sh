#!/usr/bin/env bash

# The release manifest reader (ADR-0116): every schema 1 and schema 2 fixture
# reads as its expected view. The TypeScript reader is held to the same files
# (lambdas/test/release-manifest.test.ts).

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
fixtures="${repository_root}/server/tests/fixtures/release-manifest"
# shellcheck source=server/scripts/_release-manifest.sh
source "${repository_root}/server/scripts/_release-manifest.sh"

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}

count=0
for manifest in "${fixtures}"/*-v[0-9].json; do
  expected="${manifest%.json}.view.json"
  [[ -f "${expected}" ]] || fail "no expected view for $(basename -- "${manifest}")"
  actual="$(release_manifest_jq --sort-keys --from-file "${fixtures}/view.jq" "${manifest}")"
  [[ "${actual}" == "$(jq --sort-keys . "${expected}")" ]] ||
    fail "$(basename -- "${manifest}") does not read as its view"
  count=$((count + 1))
done
[[ "${count}" -ge 5 ]] || fail "expected at least five fixtures, found ${count}"

# A game without loaders gets no loader in its spec, whatever schema 1 wrote.
release_manifest_jq -e "${RELEASE_MANIFEST} manifest_spec | has(\"loader\") | not" "${fixtures}/factorio-v1.json" >/dev/null ||
  fail "a Factorio placeholder loader reached the spec"
release_manifest_jq -e "${RELEASE_MANIFEST} manifest_spec | has(\"loader\") | not" "${fixtures}/zomboid-v1.json" >/dev/null ||
  fail "a Zomboid placeholder loader reached the spec"

# The files of one root carry their name below it.
[[ "$(release_manifest_jq -r "${RELEASE_MANIFEST} server_files_in(\"mods\")[].name" "${fixtures}/minecraft-v1.json" | paste -sd, -)" == "ae2-1.0.jar,jei-15.1.jar" ]] ||
  fail "server_files_in did not give the mods by name"

# A schema 2 release and the schema 1 release with the same files and spec
# pass the same immutability gate.
for pair in "minecraft-v1 minecraft-modpack-v2" "factorio-v1 factorio-v2" "mod-set-v1 mod-set-v2" "zomboid-v1 zomboid-v2"; do
  read -r old new <<<"${pair}"
  [[ "$(release_manifest_jq -cS "${RELEASE_MANIFEST} manifest_gate(\"minecraft\")" "${fixtures}/${old}.json")" == \
    "$(release_manifest_jq -cS "${RELEASE_MANIFEST} manifest_gate(\"minecraft\")" "${fixtures}/${new}.json")" ]] ||
    fail "${new} does not pass the gate of ${old}"
done

# rules_of <manifest>: the release block of its game's module.
rules_of() {
  local manifest="$1"
  jq -c '.release // {}' "${repository_root}/server/games/$(jq -r .game "${manifest}")/game.json" 2>/dev/null || printf '{}\n'
}
shape() {
  local manifest="$1"
  release_manifest_jq -e --argjson rules "$(rules_of "${manifest}")" "${RELEASE_MANIFEST} manifest_v2_shape(\$rules)" "${manifest}" >/dev/null
}
for manifest in "${fixtures}"/*-v2.json; do
  shape "${manifest}" || fail "$(basename -- "${manifest}") is refused"
done

scratch="$(mktemp -d)"
trap 'rm -rf -- "${scratch}"' EXIT
# refused <name> <jq edit> <fixture>: the edited fixture fails the shape check.
refused() {
  local name="$1" edit="$2" fixture="$3"
  jq "${edit}" "${fixtures}/${fixture}.json" >"${scratch}/${name}.json"
  if shape "${scratch}/${name}.json"; then fail "accepted: ${name}"; fi
}
refused no-game 'del(.game)' minecraft-modpack-v2
refused no-preset 'del(.preset)' minecraft-modpack-v2
refused escape '.server.files[0].path = "mods/../../etc/passwd"' minecraft-modpack-v2
refused unknown-root '.server.files[0].path = "bin/run.sh"' minecraft-modpack-v2
refused unmanaged-override '.server.files[2].path = "overrides/world/level.dat"' minecraft-modpack-v2
refused twice '.server.files[1].path = .server.files[0].path' minecraft-modpack-v2
refused world-data-over-override '.server.world_data = ["config/a.toml"]' minecraft-modpack-v2
refused placeholder-loader '.spec.loader = {type: "factorio", version: "2.0.77"}' factorio-v2
refused workshop-loader '.spec.loader = {type: "workshop", version: "42.20"}' zomboid-v2
refused no-runtime 'del(.spec.runtime_image)' factorio-v2
refused unknown-source '.spec.sources[.spec.sources | keys[0]] = "elsewhere"' minecraft-modpack-v2
refused client-addon-on-server '.spec.addons[0].file = "ae2-1.0.jar"' minecraft-modpack-v2
refused players-mod-differs '.client.files[1].sha256 = ("9" * 64)' mod-set-v2
refused schema-1-fields 'del(.server.files)' minecraft-modpack-v2

printf 'release manifest reader: %d fixtures\n' "${count}"
