#!/usr/bin/env bash

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
scripts="${repository_root}/server/scripts"
fixture="$(mktemp -d /tmp/spawnpoint-world-catalog-test.XXXXXXXX)"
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

export SPAWNPOINT_WORLDS_DIRECTORY="${fixture}/worlds"

main_output="$("${scripts}/world-profile.sh" world)"
grep -Fxq 'world_id=world' <<<"${main_output}"
grep -Fxq 'profile_id=main' <<<"${main_output}"
grep -Fxq 'profile_commit=0791ac0810c65fca3ca0517b9fbbbfe5023d0355' <<<"${main_output}"

vanilla_output="$("${scripts}/world-profile.sh" vanilla)"
grep -Fxq 'profile_id=vanilla-forge' <<<"${vanilla_output}"
expect_failure "unknown world" "${scripts}/world-profile.sh" missing
expect_failure "invalid world id" "${scripts}/world-profile.sh" '../main'

# The footprint (ADR-0054) is the game module's default unless the catalog
# states one; a stated one that is not a positive whole number of MiB is not a
# loadable catalog.
grep -Fxq 'footprint_memory_mib=7168' <<<"${main_output}"
grep -Fxq 'footprint_cores=1' <<<"${main_output}"
grep -Fxq 'footprint_memory_mib=3072' <<<"${vanilla_output}"
grep -Fxq 'footprint_cores=0.5' <<<"${vanilla_output}"
mkdir -p -- "${fixture}/catalogs"
jq '.worlds[0].footprint = {memory_mib: 4096, cores: 0.5}' "${repository_root}/server/worlds/catalog.json" >"${fixture}/catalogs/override.json"
override_output="$(SPAWNPOINT_WORLD_CATALOG="${fixture}/catalogs/override.json" "${scripts}/world-profile.sh" world)"
grep -Fxq 'footprint_memory_mib=4096' <<<"${override_output}"
grep -Fxq 'footprint_cores=0.5' <<<"${override_output}"
jq '.worlds[0].footprint = {memory_mib: 0, cores: 1}' "${repository_root}/server/worlds/catalog.json" >"${fixture}/catalogs/zero.json"
expect_failure "zero footprint" env SPAWNPOINT_WORLD_CATALOG="${fixture}/catalogs/zero.json" "${scripts}/world-profile.sh" world
jq '.worlds[0].footprint = {memory_mib: 6144.5, cores: 1}' "${repository_root}/server/worlds/catalog.json" >"${fixture}/catalogs/fraction.json"
expect_failure "fractional MiB" env SPAWNPOINT_WORLD_CATALOG="${fixture}/catalogs/fraction.json" "${scripts}/world-profile.sh" world

# A registry record adds one generation-backed world. Once a static world has
# been migrated, its registry record also takes precedence over the legacy
# catalog entry so the host cannot keep consulting the old release pointer.
mkdir -p -- "${fixture}/bin" "${fixture}/s3/releases/worlds/minecraft-creative"
ln -s -- "${repository_root}/server/tests/fake-aws" "${fixture}/bin/aws"
cat >"${fixture}/s3/releases/worlds/minecraft-creative/world.json" <<'EOF'
{"schema_version":1,"world_id":"minecraft-creative","game":"minecraft","display_name":"Creative","status":"active","connectivity":"zerotier","storage_layout":"generation","preset":{"id":"creative","repository":"https://github.com/DrArzter/config","commit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","profile_digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},"current_generation":{"id":"gen-123456781234123412341234567890ab","release":"42.7","created_at":"2026-09-07T18:00:00.000Z"}}
EOF
dynamic_output="$(
  PATH="${fixture}/bin:${PATH}" \
  FAKE_S3_ROOT="${fixture}/s3" \
  RELEASE_BUCKET=releases \
  SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime" \
    "${scripts}/refresh-world-catalog.sh" minecraft-creative
)"
dynamic_catalog="$(awk -F= '$1 == "catalog" { print substr($0, index($0, "=") + 1) }' <<<"${dynamic_output}")"
dynamic_profile="$(SPAWNPOINT_WORLD_CATALOG="${dynamic_catalog}" "${scripts}/world-profile.sh" minecraft-creative)"
grep -Fxq 'profile_id=creative' <<<"${dynamic_profile}"
grep -Fxq 'footprint_memory_mib=7168' <<<"${dynamic_profile}"
jq '.footprint = {memory_mib: 5120, cores: 1}' "${fixture}/s3/releases/worlds/minecraft-creative/world.json" >"${fixture}/s3/releases/worlds/minecraft-creative/world.sized.json"
mv -- "${fixture}/s3/releases/worlds/minecraft-creative/world.sized.json" "${fixture}/s3/releases/worlds/minecraft-creative/world.json"
sized_output="$(
  PATH="${fixture}/bin:${PATH}" \
  FAKE_S3_ROOT="${fixture}/s3" \
  RELEASE_BUCKET=releases \
  SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime-sized" \
    "${scripts}/refresh-world-catalog.sh" minecraft-creative
)"
sized_catalog="$(awk -F= '$1 == "catalog" { print substr($0, index($0, "=") + 1) }' <<<"${sized_output}")"
sized_profile="$(SPAWNPOINT_WORLD_CATALOG="${sized_catalog}" "${scripts}/world-profile.sh" minecraft-creative)"
grep -Fxq 'footprint_memory_mib=5120' <<<"${sized_profile}"
jq '.footprint = {memory_mib: 5120, cores: 1} | del(.footprint)' "${fixture}/s3/releases/worlds/minecraft-creative/world.json" >"${fixture}/s3/releases/worlds/minecraft-creative/world.plain.json"
mv -- "${fixture}/s3/releases/worlds/minecraft-creative/world.plain.json" "${fixture}/s3/releases/worlds/minecraft-creative/world.json"
grep -Fq '/worlds/minecraft-creative/generations/gen-123456781234123412341234567890ab/data' <<<"${dynamic_profile}"
SPAWNPOINT_WORLD_CATALOG="${dynamic_catalog}" "${scripts}/prepare-world.sh" minecraft-creative >/dev/null
jq -e '.generation == {id: "gen-123456781234123412341234567890ab", release: "42.7"}' \
  "${fixture}/worlds/minecraft-creative/generations/gen-123456781234123412341234567890ab/.spawnpoint-world.json" >/dev/null

mkdir -p -- "${fixture}/s3/releases/worlds/world"
jq '.world_id = "world" | .display_name = "Main migrated" | .preset.id = "main"' \
  "${fixture}/s3/releases/worlds/minecraft-creative/world.json" \
  >"${fixture}/s3/releases/worlds/world/world.json"
migrated_output="$(
  PATH="${fixture}/bin:${PATH}" \
  FAKE_S3_ROOT="${fixture}/s3" \
  RELEASE_BUCKET=releases \
  SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime-migrated" \
    "${scripts}/refresh-world-catalog.sh" world
)"
migrated_catalog="$(awk -F= '$1 == "catalog" { print substr($0, index($0, "=") + 1) }' <<<"${migrated_output}")"
migrated_profile="$(SPAWNPOINT_WORLD_CATALOG="${migrated_catalog}" "${scripts}/world-profile.sh" world)"
grep -Fq '/worlds/world/generations/gen-123456781234123412341234567890ab/data' <<<"${migrated_profile}"

# A restore generation carries only a checksum-addressed backup reference in
# the registry. First preparation downloads, verifies and expands it into the
# new generation; it never writes over the old directory.
restore_checksum="$(printf 'restored level\n' | sha256sum | awk '{print $1}')"
restore_source="gen-123456781234123412341234567890ab"
restore_generation="gen-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
# The archive holds the server's level folder; the world id names only the key.
mkdir -p -- "${fixture}/restore-source/world" "${fixture}/s3/backups/worlds/minecraft-creative/archives"
printf 'restored level\n' >"${fixture}/restore-source/world/level.dat"
restore_archive="${fixture}/s3/backups/worlds/minecraft-creative/archives/minecraft-creative-${restore_source}-20260908T100000Z-placeholder.tar.zst"
tar --create --zstd --file "${restore_archive}" --directory "${fixture}/restore-source" world
restore_checksum="$(sha256sum "${restore_archive}" | awk '{print $1}')"
restore_base64="$(openssl dgst -sha256 -binary "${restore_archive}" | base64 | tr -d '\n')"
restore_key="worlds/minecraft-creative/archives/minecraft-creative-${restore_source}-20260908T100000Z-${restore_checksum}.tar.zst"
mv -- "${restore_archive}" "${fixture}/s3/backups/${restore_key}"
printf 'sha256=%s,world=minecraft-creative\n%s\n' "${restore_checksum}" "${restore_base64}" \
  >"${fixture}/s3/backups/${restore_key}.fake-metadata"
jq --arg generation "${restore_generation}" --arg key "${restore_key}" --arg checksum "${restore_checksum}" '
  .current_generation = {
    id: $generation, release: "42.7", created_at: "2026-09-08T10:00:00.000Z",
    source: {kind: "backup", key: $key, checksum: $checksum, generation_id: "gen-123456781234123412341234567890ab"}
  }
' "${fixture}/s3/releases/worlds/minecraft-creative/world.json" >"${fixture}/restored-world.json"
mv -- "${fixture}/restored-world.json" "${fixture}/s3/releases/worlds/minecraft-creative/world.json"
PATH="${fixture}/bin:${PATH}" FAKE_S3_ROOT="${fixture}/s3" RELEASE_BUCKET=releases \
  SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime-restored" \
  "${scripts}/refresh-world-catalog.sh" minecraft-creative >/dev/null
PATH="${fixture}/bin:${PATH}" FAKE_S3_ROOT="${fixture}/s3" BACKUP_BUCKET=backups \
  SPAWNPOINT_WORLD_CATALOG="${fixture}/runtime-restored/world-catalog.json" \
  "${scripts}/prepare-world.sh" minecraft-creative >/dev/null
grep -Fxq 'restored level' \
  "${fixture}/worlds/minecraft-creative/generations/${restore_generation}/data/world/level.dat"
jq -e --arg key "${restore_key}" '.restore.backup_key == $key' \
  "${fixture}/worlds/minecraft-creative/generations/${restore_generation}/.spawnpoint-world.json" >/dev/null

prepare_output="$("${scripts}/prepare-world.sh" world)"
grep -Fxq 'result=prepared' <<<"${prepare_output}"
[[ -d "${fixture}/worlds/world/data" ]]
[[ -d "${fixture}/worlds/world/mods" ]]
jq -e '
  .world_id == "world" and
  .profile.id == "main" and
  .profile.commit == "0791ac0810c65fca3ca0517b9fbbbfe5023d0355"
' "${fixture}/worlds/world/.spawnpoint-world.json" >/dev/null

repeat_output="$("${scripts}/prepare-world.sh" world)"
grep -Fxq 'result=already_prepared' <<<"${repeat_output}"

"${scripts}/prepare-world.sh" vanilla >/dev/null
[[ "$(realpath "${fixture}/worlds/world")" != "$(realpath "${fixture}/worlds/vanilla")" ]]

jq '.profile.id = "vanilla-forge"' \
  "${fixture}/worlds/world/.spawnpoint-world.json" >"${fixture}/tampered-marker.json"
mv -- "${fixture}/tampered-marker.json" "${fixture}/worlds/world/.spawnpoint-world.json"
expect_failure "mismatched marker" "${scripts}/prepare-world.sh" world

# --- provenance is per world when it needs to be: one authoring repository per
#     game, and a pin bump for one world must not invalidate another's marker ---
override_commit="1111111111111111111111111111111111111111"
write_catalog() {
  local worlds="$1"
  jq -n --argjson worlds "${worlds}" '{
    schema_version: 1,
    profile_source: {
      repository: "https://example.invalid/default-profiles",
      commit: "0000000000000000000000000000000000000000"
    },
    worlds: $worlds
  }' >"${fixture}/catalog.json"
}
run_profile() {
  local world="$1"
  SPAWNPOINT_WORLD_CATALOG="${fixture}/catalog.json" "${scripts}/world-profile.sh" "${world}"
}

write_catalog "$(jq -n --arg commit "${override_commit}" '[
  {id: "inherits", display_name: "Inherits", profile_id: "inherits"},
  {id: "overrides", display_name: "Overrides", profile_id: "overrides",
   profile_source: {repository: "https://example.invalid/own-profiles", commit: $commit}}
]')"
inherited="$(run_profile inherits)"
grep -Fxq 'profile_repository=https://example.invalid/default-profiles' <<<"${inherited}"
grep -Fxq 'profile_commit=0000000000000000000000000000000000000000' <<<"${inherited}"
overridden="$(run_profile overrides)"
grep -Fxq 'profile_repository=https://example.invalid/own-profiles' <<<"${overridden}"
grep -Fxq "profile_commit=${override_commit}" <<<"${overridden}"

# the marker a prepared world carries records the world's own provenance
SPAWNPOINT_WORLD_CATALOG="${fixture}/catalog.json" "${scripts}/prepare-world.sh" overrides >/dev/null
jq -e --arg commit "${override_commit}" '
  .profile.repository == "https://example.invalid/own-profiles" and .profile.commit == $commit
' "${fixture}/worlds/overrides/.spawnpoint-world.json" >/dev/null

# A world of a console preset (ADR-0116) is named by its origin and digest.
console_digest="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
mkdir -p -- "${fixture}/s3/releases/worlds/minecraft-console"
jq --arg digest "${console_digest}" '.world_id = "minecraft-console" | .preset = {id: "console-vanilla", origin: "panel", revision: $digest, profile_digest: $digest}' \
  "${fixture}/s3/releases/worlds/minecraft-creative/world.json" >"${fixture}/s3/releases/worlds/minecraft-console/world.json"
console_output="$(
  PATH="${fixture}/bin:${PATH}" \
  FAKE_S3_ROOT="${fixture}/s3" \
  RELEASE_BUCKET=releases \
  SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime-console" \
    "${scripts}/refresh-world-catalog.sh" minecraft-console
)"
console_catalog="$(awk -F= '$1 == "catalog" { print substr($0, index($0, "=") + 1) }' <<<"${console_output}")"
console_profile="$(SPAWNPOINT_WORLD_CATALOG="${console_catalog}" "${scripts}/world-profile.sh" minecraft-console)"
grep -Fxq 'profile_repository=panel' <<<"${console_profile}"
grep -Fxq "profile_commit=${console_digest}" <<<"${console_profile}"
jq --arg digest "${console_digest}" '.preset.repository = "https://github.com/DrArzter/config"' \
  "${fixture}/s3/releases/worlds/minecraft-console/world.json" >"${fixture}/s3/releases/worlds/minecraft-console/world.mixed.json"
mv -- "${fixture}/s3/releases/worlds/minecraft-console/world.mixed.json" "${fixture}/s3/releases/worlds/minecraft-console/world.json"
refresh_console() {
  PATH="${fixture}/bin:${PATH}" FAKE_S3_ROOT="${fixture}/s3" RELEASE_BUCKET=releases \
    SPAWNPOINT_RUNTIME_DIRECTORY="${fixture}/runtime-console-mixed" "${scripts}/refresh-world-catalog.sh" minecraft-console
}
expect_failure "a console preset that also names a repository" refresh_console

write_catalog '[{"id": "bad", "display_name": "Bad", "profile_id": "bad",
  "profile_source": {"repository": "https://example.invalid/x", "commit": "not-a-sha"}}]'
expect_failure "a per-world profile_source with a short commit" run_profile bad
write_catalog '[{"id": "bad", "display_name": "Bad", "profile_id": "bad",
  "profile_source": {"commit": "1111111111111111111111111111111111111111"}}]'
expect_failure "a per-world profile_source with no repository" run_profile bad

printf 'result=passed\n'
