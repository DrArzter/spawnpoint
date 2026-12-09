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

printf 'release manifest reader: %d fixtures\n' "${count}"
