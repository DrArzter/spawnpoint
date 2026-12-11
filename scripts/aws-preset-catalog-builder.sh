#!/usr/bin/env bash

# CodeBuild entrypoint for projecting one verified preset snapshot into the
# control-plane catalog. The snapshot is data: no script from it is executed.

set -Eeuo pipefail

# shellcheck source=../server/games/_legacy-game.sh
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/../server/games/_legacy-game.sh"

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# The builders' rules in TypeScript (lambdas/tools/builder-cli.ts); the builder
# source carries the bundle at this path.
builder_cli="${BUILDER_CLI:-${repository_root}/lambdas/dist/builder-cli/builder-cli.mjs}"
# shellcheck source=scripts/_config-source.sh
source "${repository_root}/scripts/_config-source.sh"
# shellcheck source=scripts/_release-holders.sh
source "${repository_root}/scripts/_release-holders.sh"

[[ -n "${RELEASE_BUCKET:-}" && "${RELEASE_BUCKET}" != "REQUIRED_BY_CALLER" ]] || {
  printf 'error: RELEASE_BUCKET is required\n' >&2
  exit 1
}

for command in awk aws find grep jq node sha256sum sort tar; do
  command -v "${command}" >/dev/null 2>&1 || {
    printf 'error: required command not found: %s\n' "${command}" >&2
    exit 1
  }
done

workspace="$(mktemp -d /tmp/spawnpoint-preset-catalog.XXXXXXXX)"
cleanup() {
  rm -rf -- "${workspace}"
}
trap cleanup EXIT

materialize_config_source "${workspace}"
checkout="${CONFIG_CHECKOUT}"
source_origin="${CONFIG_SOURCE_ORIGIN}"
source_revision="${CONFIG_SOURCE_REVISION}"

mapfile -t profiles < <(find "${checkout}/profiles" -mindepth 2 -maxdepth 2 -type f -name profile.json -print | sort)
[[ "${#profiles[@]}" -gt 0 ]] || {
  printf 'error: repository contains no profiles\n' >&2
  exit 1
}

# Each preset directory with the digest of its files; assemble-catalog checks
# the envelopes and builds the run's catalog (lambdas/src/builder/catalog-assembly.ts).
directories="${workspace}/directories.tsv"
: >"${directories}"
for profile in "${profiles[@]}"; do
  directory="$(dirname -- "${profile}")"
  digest="$({
    while IFS= read -r -d '' file; do
      relative="${file#"${directory}/"}"
      printf '%s  %s\n' "$(sha256sum -- "${file}" | awk '{print $1}')" "${relative}"
    done < <(find "${directory}" -type f -print0 | sort -z)
  } | sha256sum | awk '{print $1}')"
  printf '%s\t%s\t%s\n' "$(basename -- "${directory}")" "${digest}" "${profile}" >>"${directories}"
done
source_revisions=""
[[ ! -f "${checkout}/profiles/.source-revisions.json" ]] || source_revisions="${checkout}/profiles/.source-revisions.json"

catalog="${workspace}/catalog.json"
assembled="$(node "${builder_cli}" assemble-catalog \
  "kind=${CONFIG_SOURCE_KIND}" \
  "origin=${source_origin}" \
  "revision=${source_revision}" \
  "snapshot_key=${CONFIG_SOURCE_KEY}" \
  "snapshot_sha256=${CONFIG_SOURCE_SHA256}" \
  "legacy_game=${LEGACY_GAME_ID}" \
  "directories=${directories}" \
  "source_revisions=${source_revisions}" \
  "out=${catalog}")"
game="$(sed -n 's/^game=//p' <<<"${assembled}")"

# Carry a preset's release history over from the published catalog (ADR-0042).
# A repository commit changes when any preset changes; the profile digest is the
# narrower identity that prevents unrelated edits from making every other preset
# look unbuilt. The digest decides only the state of the current revision:
#  - the same digest keeps build_status as it was;
#  - a changed digest starts unbuilt, and every earlier release stays listed
#    with the digest and commit it was built from, so a reader can tell that it
#    was built from an older revision.
existing="${workspace}/existing.json"
catalog_key="presets/${game}/catalog.json"
cp -- "${catalog}" "${catalog}.assembled"

# A release whose manifest exists in S3 is published, whatever the catalog
# says: a catalog written before this history was kept has forgotten releases
# that a world still runs. A folder without a manifest is a failed build and is
# never listed. The listing is best effort: without it the catalog still
# publishes.
discover_published_releases() {
  local key listing="${workspace}/listing.json" candidates="${workspace}/candidates.txt" manifests="${workspace}/manifests"
  aws s3api list-objects-v2 --bucket "${RELEASE_BUCKET}" --prefix "releases/${game}/" --output json >"${listing}" 2>/dev/null || {
    printf 'warning: could not list published releases\n' >&2
    return 0
  }
  # Which keys name a manifest of a preset in the catalog
  # (lambdas/src/builder/release-recovery.ts); a missing fetch is skipped.
  node "${builder_cli}" release-candidates "catalog=${catalog}" "listing=${listing}" "game=${game}" "out=${candidates}" >/dev/null || return 0
  while IFS= read -r key; do
    mkdir -p -- "$(dirname -- "${manifests}/${key}")"
    aws s3api get-object --bucket "${RELEASE_BUCKET}" --key "${key}" "${manifests}/${key}" >/dev/null 2>&1 || rm -f -- "${manifests}/${key}"
  done <"${candidates}"
  # releases is oldest first: a build appends, and promotion offers only the
  # releases after a world's active one. Recovered releases are older than the
  # ones the catalog kept, so every list is ordered by its manifests' created_at.
  # A listed release without a manifest keeps its place at the front.
  node "${builder_cli}" recover-releases "catalog=${catalog}" "listing=${listing}" "manifests=${manifests}" \
    "game=${game}" "legacy_game=${LEGACY_GAME_ID}" "out=${catalog}.discovered" >/dev/null || return 1
  mv -- "${catalog}.discovered" "${catalog}"
}
# The catalog is written under the ETag it was merged with (If-Match, or
# If-None-Match for the first one), so a run never puts back what another writer
# took out meanwhile, such as a preset deleted in the console (ADR-0119). A lost
# race merges again from the new catalog.
publish_catalog() {
  # Called under ||, where errexit is off: each step returns on its own failure.
  local etag="" put_error="${workspace}/put-error.txt"
  local -a condition=()
  cp -- "${catalog}.assembled" "${catalog}" || return 1
  rm -f -- "${existing}"
  if etag="$(aws s3api get-object --bucket "${RELEASE_BUCKET}" --key "${catalog_key}" "${existing}" --query ETag --output text 2>/dev/null)"; then
    # Which presets this run owns, the ids another source holds, and the carried
    # history: lambdas/src/builder/catalog-merge.ts.
    has_revisions=false
    [[ ! -f "${checkout}/profiles/.source-revisions.json" ]] || has_revisions=true
    node "${builder_cli}" merge-catalog "${catalog}" "${existing}" "${has_revisions}" "${catalog}.merged" >/dev/null || return 1
    mv -- "${catalog}.merged" "${catalog}" || return 1
  fi
  discover_published_releases || return 1

  # Holder first (ADR-0080): every release the catalog lists is held before the
  # catalog is written. A failure stops here, and the old catalog stays.
  hold_catalog_releases "${catalog}" "${game}" || return 1

  if [[ -n "${etag}" ]]; then condition=(--if-match "${etag}"); else condition=(--if-none-match '*'); fi
  aws s3api put-object \
    --bucket "${RELEASE_BUCKET}" \
    --key "${catalog_key}" \
    --body "${catalog}" \
    "${condition[@]}" \
    --server-side-encryption AES256 \
    --content-type application/json \
    >/dev/null 2>"${put_error}" && return 0
  grep -qE 'PreconditionFailed|ConditionalRequestConflict' "${put_error}" && return 2
  cat -- "${put_error}" >&2
  return 1
}

for attempt in 1 2 3 4; do
  status=0
  publish_catalog || status=$?
  ((status == 2)) || break
  printf 'catalog_changed=retry attempt=%s\n' "${attempt}" >&2
done
((status == 0)) || { printf 'error: could not write the preset catalog\n' >&2; exit 1; }

# A preset the publish dropped leaves the catalog: each of its releases is
# offered to retirement, which keeps any that a world or a backup holds
# (ADR-0119). An offer that fails leaves its release held; the reconciler
# reports it. The publish has succeeded either way.
offered=0
offer_failures=0
dropped="${workspace}/dropped-releases.tsv"
if [[ -s "${existing}" ]] && node "${builder_cli}" dropped-releases published="${existing}" written="${catalog}" out="${dropped}" >/dev/null; then
  while IFS=$'\t' read -r dropped_preset dropped_release; do
    payload="$(jq -cn --arg game "${game}" --arg preset "${dropped_preset}" --arg release "${dropped_release}" \
      --arg by "publish:${CONFIG_SOURCE_KIND}@${source_revision}" \
      '{gameId: $game, presetId: $preset, release: $release, confirmation: "\($game)/\($preset)@\($release)", requestedBy: $by}')"
    if aws lambda invoke --function-name "${RELEASE_RETIREMENT_FUNCTION_NAME:-spawnpoint-release-retirement}" \
      --invocation-type Event --cli-binary-format raw-in-base64-out --payload "${payload}" /dev/null >/dev/null; then
      offered=$((offered + 1))
    else
      offer_failures=$((offer_failures + 1))
      printf 'warning: release %s@%s was not offered to retirement\n' "${dropped_preset}" "${dropped_release}" >&2
    fi
  done <"${dropped}"
elif [[ -s "${existing}" ]]; then
  printf 'warning: could not list the releases of dropped presets\n' >&2
  offer_failures=1
fi

printf 'result=preset_catalog_ready\n'
printf 'retirement_offers=%s\n' "${offered}"
printf 'retirement_offer_failures=%s\n' "${offer_failures}"
printf 'game=%s\n' "${game}"
printf 'source_kind=%s\n' "${CONFIG_SOURCE_KIND}"
printf 'source_revision=%s\n' "${source_revision}"
printf 'config_commit=%s\n' "${source_revision}"
printf 'presets=%s\n' "${#profiles[@]}"
printf 'catalog_key=%s\n' "${catalog_key}"
