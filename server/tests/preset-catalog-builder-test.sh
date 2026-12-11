#!/usr/bin/env bash

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
builder="${repository_root}/scripts/aws-preset-catalog-builder.sh"
fixture="$(mktemp -d /tmp/spawnpoint-preset-catalog-test.XXXXXXXX)"
cleanup() {
  rm -rf -- "${fixture}"
}
trap cleanup EXIT

config="${fixture}/config"
mkdir -p -- "${config}/profiles/factorio-vanilla" "${config}/profiles/space-age" "${fixture}/bin"
git -C "${config}" init --quiet
jq -n '{schema_version: 1, game: "factorio", id: "factorio-vanilla", display_name: "Factorio vanilla"}' >"${config}/profiles/factorio-vanilla/profile.json"
# Space Age names its own footprint (ADR-0054); vanilla takes the game's.
# One preset in schema 2 (ADR-0116): a repository moves one file at a time.
jq -n '{schema_version: 2, game: "factorio", id: "space-age", display_name: "Factorio Space Age", footprint: {memory_mib: 14336, cores: 2},
  spec: {version: "2.0.77", runtime_image: ("registry.example.invalid/factorio:2.0.77@sha256:" + ("a" * 64))}}' >"${config}/profiles/space-age/profile.json"
git -C "${config}" add profiles
git -C "${config}" -c user.name=Test -c user.email=test@example.invalid commit --quiet -m profiles
commit="$(git -C "${config}" rev-parse HEAD)"

ln -s -- "${repository_root}/server/tests/fake-aws" "${fixture}/bin/aws"
export FAKE_S3_ROOT="${fixture}/s3"
url="https://github.com/DrArzter/my-docker-factorio-server-config.git"
source_key="config-sources/DrArzter/my-docker-factorio-server-config/${commit}.tar.gz"
source_archive="${fixture}/config-source.tar.gz"
git -C "${config}" archive --format=tar.gz --output="${source_archive}" "${commit}" profiles
source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
mkdir -p -- "${FAKE_S3_ROOT}/spawnpoint-test-releases/$(dirname -- "${source_key}")"
cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"

run_builder() {
  env \
    PATH="${fixture}/bin:${PATH}" \
    CONFIG_REPOSITORY_URL="${url}" \
    CONFIG_COMMIT="${commit}" \
    CONFIG_SOURCE_KEY="${source_key}" \
    CONFIG_SOURCE_SHA256="${source_sha256}" \
    RELEASE_BUCKET=spawnpoint-test-releases \
    "${builder}"
}

if env \
  PATH="${fixture}/bin:${PATH}" \
  CONFIG_REPOSITORY_URL="${url}" \
  CONFIG_COMMIT="${commit}" \
  CONFIG_SOURCE_KEY="${source_key}" \
  CONFIG_SOURCE_SHA256=0000000000000000000000000000000000000000000000000000000000000000 \
  RELEASE_BUCKET=spawnpoint-test-releases \
  "${builder}" >/dev/null 2>&1; then
  printf 'expected failure: tampered config snapshot\n' >&2
  exit 1
fi

output="$(run_builder)"
grep -qx 'result=preset_catalog_ready' <<<"${output}"
grep -qx 'presets=2' <<<"${output}"
grep -qx 'source_kind=github-snapshot' <<<"${output}"
grep -qx "source_revision=${commit}" <<<"${output}"
catalog="${FAKE_S3_ROOT}/spawnpoint-test-releases/presets/factorio/catalog.json"
jq -e --arg commit "${commit}" --arg key "${source_key}" --arg sha256 "${source_sha256}" '
  .schema_version == 3 and .game == "factorio" and (has("source") | not)
  and all(.presets[]; .source == {kind: "github-snapshot", origin: "https://github.com/DrArzter/my-docker-factorio-server-config",
    revision: $commit, snapshot: {key: $key, sha256: $sha256}})
  and ([.presets[].id] | sort) == ["factorio-vanilla", "space-age"]
  and all(.presets[]; .build_status == "unbuilt" and .releases == [] and .latest_release == null and (.profile_digest | length == 64))
' "${catalog}" >/dev/null
jq -e '
  (.presets[] | select(.id == "space-age") | .footprint == {memory_mib: 14336, cores: 2})
  and (.presets[] | select(.id == "factorio-vanilla") | has("footprint") | not)
' "${catalog}" >/dev/null

jq '(.presets[] | select(.id == "factorio-vanilla")) |= (.build_status = "ready" | .releases = ["1.0"] | .latest_release = "1.0")' \
  "${catalog}" >"${catalog}.updated"
mv -- "${catalog}.updated" "${catalog}"
run_builder >/dev/null
jq -e '
  (.presets[] | select(.id == "factorio-vanilla") | .build_status == "ready" and .releases == ["1.0"] and .latest_release == "1.0")
  and (.presets[] | select(.id == "space-age") | .build_status == "unbuilt")
' "${catalog}" >/dev/null

# An unrelated repository commit must not move an unchanged preset's Source.
original_commit="${commit}"
git -C "${config}" -c user.name=Test -c user.email=test@example.invalid commit --quiet --allow-empty -m unrelated
commit="$(git -C "${config}" rev-parse HEAD)"
source_key="config-sources/DrArzter/my-docker-factorio-server-config/${commit}.tar.gz"
git -C "${config}" archive --format=tar.gz --output="${source_archive}" "${commit}" profiles
source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"
run_builder >/dev/null
jq -e --arg original "${original_commit}" --arg current "${commit}" '
  all(.presets[]; .source.revision == $current and .source_commit == $original)
' "${catalog}" >/dev/null

# Full-history publishers can correct legacy catalog provenance independently
# of readiness. Each profile gets its own path-specific revision.
revisions="$(jq -cn --arg first "${original_commit}" --arg second "${commit}" '{"factorio-vanilla": $first, "space-age": $second}')"
git -C "${config}" archive --format=tar.gz --output="${source_archive}" \
  --add-virtual-file="profiles/.source-revisions.json:${revisions}" "${commit}" profiles
source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"
run_builder >/dev/null
jq -e --arg first "${original_commit}" --arg second "${commit}" '
  (.presets[] | select(.id == "factorio-vanilla") | .source_commit == $first and .build_status == "ready" and .latest_release == "1.0")
  and (.presets[] | select(.id == "space-age") | .source_commit == $second)
' "${catalog}" >/dev/null

git -C "${config}" archive --format=tar.gz --output="${source_archive}" \
  --add-virtual-file='profiles/.source-revisions.json:{"space-age":"main"}' "${commit}" profiles
source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"
if run_builder >/dev/null 2>&1; then
  printf 'expected failure: invalid profile revision\n' >&2
  exit 1
fi

git -C "${config}" archive --format=tar.gz --output="${source_archive}" \
  --add-virtual-file="profiles/.source-revisions.json:{\"space-age\":\"${commit}\"}" "${commit}" profiles
source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"
if run_builder >/dev/null 2>&1; then
  printf 'expected failure: missing profile revision\n' >&2
  exit 1
fi

# --- Release history across digests (ADR-0042) ---
publish_snapshot() {
  local message="$1"
  git -C "${config}" add profiles
  git -C "${config}" -c user.name=Test -c user.email=test@example.invalid commit --quiet --allow-empty -m "${message}"
  commit="$(git -C "${config}" rev-parse HEAD)"
  source_key="config-sources/DrArzter/my-docker-factorio-server-config/${commit}.tar.gz"
  git -C "${config}" archive --format=tar.gz --output="${source_archive}" "${commit}" profiles
  source_sha256="$(sha256sum -- "${source_archive}" | awk '{print $1}')"
  cp -- "${source_archive}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${source_key}"
}
preset_field() {
  local id="$1" path="$2"
  jq -r --arg id "${id}" ".presets[] | select(.id == \$id) | ${path}" "${catalog}"
}
releases_root="${FAKE_S3_ROOT}/spawnpoint-test-releases/releases/factorio/factorio-vanilla"
put_manifest() {
  local release="$1" created_at="${2:-2026-11-01T00:00:00Z}"
  mkdir -p -- "${releases_root}/${release}"
  jq -n --arg release "${release}" --arg commit "${commit}" --arg created_at "${created_at}" \
    '{game: "factorio", release: $release, created_at: $created_at, source_profile: {id: "factorio-vanilla", repository: "https://github.com/DrArzter/my-docker-factorio-server-config", commit: $commit}}' \
    >"${releases_root}/${release}/manifest.json"
}

# The ready release "1.0" was built from this digest and commit.
publish_snapshot "revision before the edit"
run_builder >/dev/null
old_digest="$(preset_field factorio-vanilla .profile_digest)"
old_commit="$(preset_field factorio-vanilla .source_commit)"
[[ "$(preset_field factorio-vanilla .build_status)" == ready ]]

# A digest change starts unbuilt but keeps every release, marked with the
# revision it was built from. latest_release stays the newest published one.
printf 'edited\n' >"${config}/profiles/factorio-vanilla/extra.txt"
publish_snapshot "edit the profile"
run_builder >/dev/null
jq -e --arg old_digest "${old_digest}" --arg old_commit "${old_commit}" '
  (.presets[] | select(.id == "factorio-vanilla")
    | .profile_digest != $old_digest and .build_status == "unbuilt"
      and .releases == ["1.0"] and .latest_release == "1.0"
      and .built_from == {"1.0": {profile_digest: $old_digest, source_commit: $old_commit}})
  and (.presets[] | select(.id == "space-age") | .build_status == "unbuilt" and .releases == [] and (has("built_from") | not))
' "${catalog}" >/dev/null

# A folder without a manifest is a failed build and is never listed. A
# published release that the catalog does not list is added, from an unknown
# revision, and does not take latest_release from a known one.
mkdir -p -- "${releases_root}/2.0/mods"
printf 'partial\n' >"${releases_root}/2.0/mods/example.zip"
put_manifest 1.5
run_builder >/dev/null
[[ "$(preset_field factorio-vanilla '.releases | join(",")')" == "1.0,1.5" ]]
[[ "$(preset_field factorio-vanilla .latest_release)" == "1.0" ]]
[[ "$(preset_field factorio-vanilla '.built_from["1.5"].profile_digest')" == null ]]
[[ "$(preset_field factorio-vanilla '.built_from["1.0"].profile_digest')" == "${old_digest}" ]]

# A catalog that forgot its history (the entry was reset on a digest change)
# gets it back from the manifests, so a world's release stays usable.
jq '(.presets[] | select(.id == "factorio-vanilla")) |= (.releases = [] | .latest_release = null | del(.built_from))' \
  "${catalog}" >"${catalog}.forgotten"
mv -- "${catalog}.forgotten" "${catalog}"
run_builder >/dev/null
jq -e '
  .presets[] | select(.id == "factorio-vanilla")
  | .build_status == "unbuilt" and .releases == ["1.5"] and .latest_release == "1.5"
    and .built_from["1.5"].profile_digest == null
' "${catalog}" >/dev/null

# releases stays oldest first, because promotion offers only the releases
# after a world's active one. A recovered release is older than the kept ones.
put_manifest 1.7 2026-11-02T00:00:00Z
jq '(.presets[] | select(.id == "factorio-vanilla")) |= (.releases = ["1.7"] | .latest_release = "1.7")' \
  "${catalog}" >"${catalog}.newer"
mv -- "${catalog}.newer" "${catalog}"
run_builder >/dev/null
[[ "$(preset_field factorio-vanilla '.releases | join(",")')" == "1.5,1.7" ]]
[[ "$(preset_field factorio-vanilla .latest_release)" == "1.7" ]]

# A list written newest first by an earlier recovery is put back in order.
jq '(.presets[] | select(.id == "factorio-vanilla")) |= (.releases = ["1.7", "1.5"])' \
  "${catalog}" >"${catalog}.reversed"
mv -- "${catalog}.reversed" "${catalog}"
run_builder >/dev/null
[[ "$(preset_field factorio-vanilla '.releases | join(",")')" == "1.5,1.7" ]]

# Without a listing the catalog still publishes and keeps what it has.
FAKE_S3_LIST_FAIL=true run_builder >/dev/null 2>&1
[[ "$(preset_field factorio-vanilla '.releases | join(",")')" == "1.5,1.7" ]]

# A published schema 2 catalog has one source at the top. The builder rewrites
# it as schema 3 and keeps every preset's history.
jq '.schema_version = 2 | .presets[0].source as $source
  | .source = {repository: $source.origin, commit: $source.revision, snapshot: $source.snapshot}
  | .presets |= map(del(.source))' "${catalog}" >"${catalog}.v2"
mv -- "${catalog}.v2" "${catalog}"
run_builder >/dev/null
[[ "$(preset_field factorio-vanilla '.releases | join(",")')" == "1.5,1.7" ]]
jq -e '.schema_version == 3 and (has("source") | not) and all(.presets[]; .source.revision == $current)' \
  --arg current "${commit}" "${catalog}" >/dev/null

# A schema 3 entry without source_commit takes its revision from its source.
jq '(.presets[] | select(.id == "factorio-vanilla")) |= (del(.source_commit) | .source.revision = "'"${original_commit}"'")' \
  "${catalog}" >"${catalog}.bare"
mv -- "${catalog}.bare" "${catalog}"
run_builder >/dev/null
[[ "$(preset_field factorio-vanilla .source_commit)" == "${original_commit}" ]]

# One catalog holds presets of several sources (ADR-0116): this run keeps the
# others as they are, and never takes over an id another source holds.
console_entry='{"id":"console-vanilla","display_name":"Console vanilla","profile_digest":"'"$(printf 'c%.0s' {1..64})"'","build_status":"ready","releases":["1.0"],"latest_release":"1.0","source":{"kind":"panel","origin":"panel","revision":"'"$(printf 'c%.0s' {1..64})"'","snapshot":{"key":"preset-sources/panel/factorio/console-vanilla/x.json","sha256":"'"$(printf 'd%.0s' {1..64})"'"}}}'
jq --argjson entry "${console_entry}" '.presets += [$entry]' "${catalog}" >"${catalog}.mixed"
mv -- "${catalog}.mixed" "${catalog}"
run_builder >/dev/null
jq -e --argjson entry "${console_entry}" '([.presets[] | select(.id == "console-vanilla")] == [$entry]) and (.presets | length) == 3' \
  "${catalog}" >/dev/null
jq --argjson entry "${console_entry}" '.presets += [$entry | .id = "space-age"]' "${catalog}" >"${catalog}.taken"
cp -- "${catalog}.taken" "${catalog}"
if taken_output="$(run_builder 2>&1)"; then
  printf 'FAIL: a source took over an id another source holds\n' >&2
  exit 1
fi
grep -q 'preset id already held by another source: space-age' <<<"${taken_output}"
cmp -s -- "${catalog}.taken" "${catalog}"

# A console preset (ADR-0116 section 4): the file the API wrote under its
# digest, checked against its key and published beside the GitHub presets.
jq '.presets |= map(select(.id != "space-age"))' "${catalog}" >"${catalog}.clean"
mv -- "${catalog}.clean" "${catalog}"
panel_file="${fixture}/panel-preset.json"
printf '%s\n' '{"schema_version":2,"game":"factorio","id":"console-vanilla","display_name":"Console vanilla","spec":{"version":"2.0.77","runtime_image":"registry.example.invalid/factorio:2@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}' >"${panel_file}"
panel_digest="$(sha256sum -- "${panel_file}" | awk '{print $1}')"
panel_key="preset-sources/panel/factorio/console-vanilla/${panel_digest}.json"
mkdir -p -- "${FAKE_S3_ROOT}/spawnpoint-test-releases/$(dirname -- "${panel_key}")"
cp -- "${panel_file}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${panel_key}"
run_panel() {
  env PATH="${fixture}/bin:${PATH}" CONFIG_SOURCE_KIND=panel CONFIG_REPOSITORY_URL=panel \
    CONFIG_COMMIT="${1}" CONFIG_SOURCE_KEY="${2}" CONFIG_SOURCE_SHA256="${1}" \
    RELEASE_BUCKET=spawnpoint-test-releases "${builder}"
}
github_before="$(jq -c '[.presets[] | select(.source.kind == "github-snapshot")]' "${catalog}")"
run_panel "${panel_digest}" "${panel_key}" >/dev/null
jq -e --arg digest "${panel_digest}" --arg key "${panel_key}" --argjson github "${github_before}" '
  .schema_version == 3
  and ([.presets[] | select(.source.kind == "github-snapshot")] == $github)
  and (.presets[] | select(.id == "console-vanilla")
    | .source == {kind: "panel", origin: "panel", revision: $digest, snapshot: {key: $key, sha256: $digest}}
      and .build_status == "unbuilt" and (has("source_commit") | not))
' "${catalog}" >/dev/null

# A second console preset keeps the first; a GitHub publish keeps both.
second_file="${fixture}/panel-second.json"
jq -c '.id = "console-two" | .display_name = "Console two"' "${panel_file}" >"${second_file}"
second_digest="$(sha256sum -- "${second_file}" | awk '{print $1}')"
second_key="preset-sources/panel/factorio/console-two/${second_digest}.json"
mkdir -p -- "${FAKE_S3_ROOT}/spawnpoint-test-releases/$(dirname -- "${second_key}")"
cp -- "${second_file}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${second_key}"
run_panel "${second_digest}" "${second_key}" >/dev/null
run_builder >/dev/null
jq -e '[.presets[] | select(.source.kind == "panel") | .id] | sort == ["console-two", "console-vanilla"]' "${catalog}" >/dev/null

# The adapter refuses a file whose bytes, key or own id do not agree.
before="$(sha256sum -- "${catalog}")"
for refused in \
  "${panel_digest}|preset-sources/panel/factorio/console-two/${panel_digest}.json" \
  "${second_digest}|${panel_key}" \
  "${panel_digest}|preset-sources/panel/minecraft/console-vanilla/${panel_digest}.json"; do
  digest="${refused%%|*}"
  key="${refused#*|}"
  mkdir -p -- "${FAKE_S3_ROOT}/spawnpoint-test-releases/$(dirname -- "${key}")"
  [[ -f "${FAKE_S3_ROOT}/spawnpoint-test-releases/${key}" ]] || cp -- "${panel_file}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${key}"
  if run_panel "${digest}" "${key}" >/dev/null 2>&1; then
    printf 'FAIL: the panel adapter accepted %s\n' "${refused}" >&2
    exit 1
  fi
done
[[ "$(sha256sum -- "${catalog}")" == "${before}" ]]

# A console preset never takes over a GitHub id.
taken_file="${fixture}/panel-taken.json"
jq -c '.id = "factorio-vanilla"' "${panel_file}" >"${taken_file}"
taken_digest="$(sha256sum -- "${taken_file}" | awk '{print $1}')"
taken_key="preset-sources/panel/factorio/factorio-vanilla/${taken_digest}.json"
mkdir -p -- "${FAKE_S3_ROOT}/spawnpoint-test-releases/$(dirname -- "${taken_key}")"
cp -- "${taken_file}" "${FAKE_S3_ROOT}/spawnpoint-test-releases/${taken_key}"
if run_panel "${taken_digest}" "${taken_key}" >/dev/null 2>&1; then
  printf 'FAIL: a console preset took over a GitHub id\n' >&2
  exit 1
fi

# The catalog is written under the ETag it was merged with. A preset deleted in
# the console while a publish runs stays deleted: the lost race merges again.
panel_id="$(jq -r 'first(.presets[] | select(.source.kind == "panel") | .id)' "${catalog}")"
[[ -n "${panel_id}" && "${panel_id}" != null ]] || { printf 'FAIL: no console preset to delete\n' >&2; exit 1; }
raced="${fixture}/raced-catalog.json"
jq --arg id "${panel_id}" '.presets |= map(select(.id != $id))' "${catalog}" >"${raced}"
race_log="${fixture}/race.log"
FAKE_S3_RACE_KEY=presets/factorio/catalog.json FAKE_S3_RACE_BODY="${raced}" run_builder >/dev/null 2>"${race_log}"
grep -q 'catalog_changed=retry attempt=1' "${race_log}" || { printf 'FAIL: the lost race was not retried\n' >&2; exit 1; }
[[ ! -e "${raced}" ]] || { printf 'FAIL: the race did not happen\n' >&2; exit 1; }
if jq -e --arg id "${panel_id}" 'any(.presets[]; .id == $id)' "${catalog}" >/dev/null; then
  printf 'FAIL: a publish brought back a deleted console preset\n' >&2
  exit 1
fi

# A preset removed from its repository leaves the catalog at the next publish,
# and each of its releases is offered to retirement (ADR-0119).
removed="${fixture}/with-removed.json"
jq '.presets += [(first(.presets[] | select(.source.kind != "panel")) | .id = "removed-one" | .releases = ["1.0", "1.1"] | .latest_release = "1.1")]' \
  "${catalog}" >"${removed}"
cp -- "${removed}" "${catalog}"
offers="${fixture}/offers.log"
publish_output="$(FAKE_LAMBDA_LOG="${offers}" run_builder)"
grep -qx 'retirement_offers=2' <<<"${publish_output}" || { printf 'FAIL: the dropped releases were not offered\n' >&2; exit 1; }
grep -qx 'retirement_offer_failures=0' <<<"${publish_output}"
if jq -e 'any(.presets[]; .id == "removed-one")' "${catalog}" >/dev/null; then
  printf 'FAIL: a preset removed from its repository stayed in the catalog\n' >&2
  exit 1
fi
jq -se 'map(.presetId + "@" + .release + " " + .confirmation) == ["removed-one@1.0 factorio/removed-one@1.0", "removed-one@1.1 factorio/removed-one@1.1"]
  and all(.[]; .gameId == "factorio" and (.requestedBy | startswith("publish:")))' "${offers}" >/dev/null \
  || { printf 'FAIL: the offers are not the dropped releases\n' >&2; cat -- "${offers}" >&2; exit 1; }
# A publish that drops nothing offers nothing.
: >"${offers}"
grep -qx 'retirement_offers=0' <<<"$(FAKE_LAMBDA_LOG="${offers}" run_builder)"
[[ ! -s "${offers}" ]]

printf 'result=passed\n'
