#!/usr/bin/env bash

# The release pipeline's safety properties: a manifest is immutable and schema-valid,
# and reconciliation refuses bad input while never destroying the mods it replaces.

set -Eeuo pipefail

REPOSITORY_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPTS="${REPOSITORY_ROOT}/server/scripts"
# Schema 2 releases always name their preset (ADR-0116).
export RELEASE_PROFILE_ID=test-preset
export RELEASE_PROFILE_REPOSITORY=https://github.com/example/config
export RELEASE_PROFILE_COMMIT=0123456789abcdef0123456789abcdef01234567
fixture="$(mktemp -d /tmp/spawnpoint-release-test.XXXXXXXX)"
cleanup() {
  rm -rf -- "${fixture}"
}
trap cleanup EXIT

expect_failure() {
  local label="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    printf 'expected failure: %s\n' "${label}" >&2
    exit 1
  fi
}

# --- fixture release payload ---
mkdir -p -- "${fixture}/release/mods" "${fixture}/server"
printf 'jar one\n' >"${fixture}/release/mods/alpha.jar"
printf 'jar two, different bytes\n' >"${fixture}/release/mods/beta.jar"
printf 'not a mod\n' >"${fixture}/release/mods/readme.txt"

manifest="${fixture}/release/manifest.json"

# --- build: happy path ---
build_output="$("${SCRIPTS}/build-release-manifest.sh" 1.0 1.20.1 47.4.0 "${fixture}/release/mods" "${manifest}")"
grep -qx 'result=manifest_created' <<<"${build_output}"
grep -qx 'mods=2' <<<"${build_output}"

# The manifest records exactly the JARs, with real digests, and validates against
# the same rules reconcile-release.sh enforces.
jq -e '
  .schema_version == 2 and
  .release == "1.0" and
  .spec.loader == {type: "forge", version: "47.4.0"} and
  ([.server.files[].path] == ["mods/alpha.jar", "mods/beta.jar"]) and
  all(.server.files[]; .sha256 | test("^[0-9a-f]{64}$"))
' "${manifest}" >/dev/null
expected_sha="$(sha256sum -- "${fixture}/release/mods/alpha.jar" | awk '{print $1}')"
[[ "$(jq -r '.server.files[0].sha256' "${manifest}")" == "${expected_sha}" ]]

# --- build: refusals ---
expect_failure "manifest is immutable" \
  "${SCRIPTS}/build-release-manifest.sh" 1.1 1.20.1 47.4.0 "${fixture}/release/mods" "${manifest}"
expect_failure "release must be MAJOR.MINOR" \
  "${SCRIPTS}/build-release-manifest.sh" v1 1.20.1 47.4.0 "${fixture}/release/mods" "${fixture}/release/bad.json"
mkdir -p -- "${fixture}/empty-mods"
empty_manifest="${fixture}/release/empty.json"
empty_output="$(
  "${SCRIPTS}/build-release-manifest.sh" \
    1.1 1.20.1 47.4.0 "${fixture}/empty-mods" "${empty_manifest}"
)"
grep -qx 'mods=0' <<<"${empty_output}"
jq -e '.server.files == []' "${empty_manifest}" >/dev/null

# --- reconcile: fresh target ---
target="${fixture}/server/mods"
reconcile_output="$("${SCRIPTS}/reconcile-release.sh" "${manifest}" "${target}")"
grep -qx 'result=reconciled' <<<"${reconcile_output}"
grep -qx 'mods=2' <<<"${reconcile_output}"
cmp -- "${fixture}/release/mods/alpha.jar" "${target}/alpha.jar"
cmp -- "${manifest}" "${target}/.spawnpoint-release.json"
[[ ! -e "${target}/readme.txt" ]]
[[ "$(stat --format '%a' -- "${target}")" == "755" ]]
[[ "$(stat --format '%a' -- "${target}/alpha.jar")" == "644" ]]
[[ "$(stat --format '%a' -- "${target}/.spawnpoint-release.json")" == "644" ]]
# The game user owns the mods and their directory, so a mod may rewrite its
# own jar at boot even where the image does not hand /data over again
# (a session volume after a Spot move, 2026-11-27).
if ((EUID == 0)); then
  [[ "$(stat --format '%u:%g' -- "${target}")" == "1000:1000" ]]
  [[ "$(stat --format '%u:%g' -- "${target}/alpha.jar")" == "1000:1000" ]]
  owned="${fixture}/owned/mods"
  GAME_DATA_OWNER=1234:5678 "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${owned}" >/dev/null
  [[ "$(stat --format '%u:%g' -- "${owned}/alpha.jar")" == "1234:5678" ]]
fi

# Reconcile keeps its lock file beside the target; stage and backup directories
# must not survive, in success or in failure.
no_stage_or_backup_litter() {
  [[ -z "$(find "${fixture}/server" -mindepth 1 -maxdepth 1 -name '.mods.*' -print -quit)" ]]
}

# --- reconcile: replaces an existing target exactly, and cleans up its backup ---
printf 'stale mod that must disappear\n' >"${target}/stale.jar"
"${SCRIPTS}/reconcile-release.sh" "${manifest}" "${target}" >/dev/null
[[ ! -e "${target}/stale.jar" ]]
no_stage_or_backup_litter

# --- reconcile: a tampered payload is refused and the live target is untouched ---
printf 'tampered\n' >>"${fixture}/release/mods/beta.jar"
before="$(find "${target}" -type f -exec sha256sum {} + | sort)"
expect_failure "tampered payload" "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${target}"
after="$(find "${target}" -type f -exec sha256sum {} + | sort)"
[[ "${before}" == "${after}" ]]
no_stage_or_backup_litter

# Same size, other bytes: only the hash of the staged copy can catch it.
original_bytes="$(jq -r '.server.files[] | select(.path == "mods/beta.jar") | .bytes' "${manifest}")"
head -c "${original_bytes}" /dev/zero >"${fixture}/release/mods/beta.jar"
expect_failure "same-size tampered payload" "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${target}"
after="$(find "${target}" -type f -exec sha256sum {} + | sort)"
[[ "${before}" == "${after}" ]]
no_stage_or_backup_litter
# restore the payload for the remaining cases
printf 'jar two, different bytes\n' >"${fixture}/release/mods/beta.jar"

# --- reconcile: refusals ---
expect_failure "target must be named mods" \
  "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${fixture}/server/not-mods"
expect_failure "target must not replace its own source" \
  "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${fixture}/release/mods"

tampered_manifest="${fixture}/tampered.json"
jq '.server.files[1].path = .server.files[0].path' "${manifest}" >"${tampered_manifest}"
expect_failure "duplicate manifest entries" \
  "${SCRIPTS}/reconcile-release.sh" "${tampered_manifest}" "${target}"

jq '.spec.loader.type = "bukkit"' "${manifest}" >"${tampered_manifest}"
expect_failure "wrong loader type" \
  "${SCRIPTS}/reconcile-release.sh" "${tampered_manifest}" "${target}"

# --- reconcile: a concurrent run is refused, not raced ---
lock_file="${fixture}/server/.spawnpoint-mods.reconcile.lock"
exec 8>"${lock_file}"
flock -n 8
expect_failure "second reconciliation while one holds the lock" \
  "${SCRIPTS}/reconcile-release.sh" "${manifest}" "${target}"
exec 8>&-

printf 'release-reconcile-test: ok\n'
