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
# shellcheck source=server/scripts/_release-manifest.sh
source "${repository_root}/server/scripts/_release-manifest.sh"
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

entries="${workspace}/entries.jsonl"
game=""
for profile in "${profiles[@]}"; do
  directory="$(dirname -- "${profile}")"
  directory_id="$(basename -- "${directory}")"
  # The envelope only (ADR-0116); the release builder checks the game's spec.
  jq -L "${repository_root}/server/scripts" -e --arg legacy_game "${LEGACY_GAME_ID}" --arg id "${directory_id}" \
    'include "preset"; preset_envelope_shape($legacy_game; $id) and (.display_name | preset_display_name_shape)' "${profile}" >/dev/null || {
    printf 'error: invalid profile metadata: %s\n' "${directory_id}" >&2
    exit 1
  }
  profile_game="$(jq -L "${repository_root}/server/scripts" -r --arg legacy_game "${LEGACY_GAME_ID}" 'include "preset"; preset_game($legacy_game)' "${profile}")"
  if [[ -z "${game}" ]]; then
    game="${profile_game}"
  elif [[ "${profile_game}" != "${game}" ]]; then
    printf 'error: one configuration repository cannot mix games\n' >&2
    exit 1
  fi
  digest="$({
    while IFS= read -r -d '' file; do
      relative="${file#"${directory}/"}"
      printf '%s  %s\n' "$(sha256sum -- "${file}" | awk '{print $1}')" "${relative}"
    done < <(find "${directory}" -type f -print0 | sort -z)
  } | sha256sum | awk '{print $1}')"
  profile_revision="${source_revision}"
  if [[ -f "${checkout}/profiles/.source-revisions.json" ]]; then
    profile_revision="$(jq -er --arg id "${directory_id}" '.[$id] // error("missing profile source revision")' "${checkout}/profiles/.source-revisions.json")"
  fi
  # ADR-0054: a preset may need more than its game's footprint (a heavy modpack).
  jq -cn \
    --arg id "${directory_id}" \
    --arg display_name "$(jq -r '.display_name' "${profile}")" \
    --argjson footprint "$(jq -c '.footprint // null' "${profile}")" \
    --arg profile_digest "${digest}" \
    --arg source_commit "${profile_revision}" \
    --arg kind "${CONFIG_SOURCE_KIND}" \
    '{id: $id, display_name: $display_name, profile_digest: $profile_digest, build_status: "unbuilt", releases: [], latest_release: null}
      + (if $kind == "panel" then {} else {source_commit: $source_commit} end)
      + (if $footprint == null then {} else {footprint: $footprint} end)' \
    >>"${entries}"
done

# Catalog schema 3 (ADR-0116 section 3): each preset carries the source it was
# materialized from. source_commit stays: it is the preset's own last change.
catalog="${workspace}/catalog.json"
jq -s \
  --arg game "${game}" \
  --arg kind "${CONFIG_SOURCE_KIND}" \
  --arg origin "${source_origin}" \
  --arg revision "${source_revision}" \
  --arg snapshot_key "${CONFIG_SOURCE_KEY}" \
  --arg snapshot_sha256 "${CONFIG_SOURCE_SHA256}" \
  '{kind: $kind, origin: $origin, revision: $revision, snapshot: {key: $snapshot_key, sha256: $snapshot_sha256}} as $source
    | {schema_version: 3, game: $game, presets: map(. + {source: $source})}' \
  "${entries}" >"${catalog}"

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
if aws s3api get-object --bucket "${RELEASE_BUCKET}" --key "${catalog_key}" "${existing}" >/dev/null 2>&1; then
  # Which presets this run owns, the ids another source holds, and the carried
  # history: lambdas/src/builder/catalog-merge.ts.
  has_revisions=false
  [[ ! -f "${checkout}/profiles/.source-revisions.json" ]] || has_revisions=true
  node "${builder_cli}" merge-catalog "${catalog}" "${existing}" "${has_revisions}" "${catalog}.merged" >/dev/null || exit 1
  mv -- "${catalog}.merged" "${catalog}"
fi

# A release whose manifest exists in S3 is published, whatever the catalog
# says: a catalog written before this history was kept has forgotten releases
# that a world still runs. A folder without a manifest is a failed build and is
# never listed. The listing is best effort: without it the catalog still
# publishes.
discover_published_releases() {
  local listing key id release manifest listed known="${workspace}/known-releases.txt" found="${workspace}/discovered.jsonl"
  : >"${found}"
  jq -r '.presets[] | .id as $id | (.releases[]?) | "\($id)/\(.)"' "${catalog}" >"${known}"
  listing="$(aws s3api list-objects-v2 --bucket "${RELEASE_BUCKET}" --prefix "releases/${game}/" --output json 2>/dev/null | jq -r '(.Contents // [])[].Key')" || {
    printf 'warning: could not list published releases\n' >&2
    return 0
  }
  while IFS= read -r key; do
    [[ "${key}" =~ ^releases/${game}/([a-z0-9][a-z0-9-]{0,31})/([0-9]+\.[0-9]+)/manifest\.json$ ]] || continue
    id="${BASH_REMATCH[1]}"
    release="${BASH_REMATCH[2]}"
    listed=false
    grep -qxF -- "${id}/${release}" "${known}" && listed=true
    jq -e --arg id "${id}" '.presets | any(.id == $id)' "${catalog}" >/dev/null || continue
    manifest="${workspace}/discovered-manifest.json"
    aws s3api get-object --bucket "${RELEASE_BUCKET}" --key "${key}" "${manifest}" >/dev/null 2>&1 || continue
    release_manifest_jq -ce --arg legacy_game "${LEGACY_GAME_ID}" --arg game "${game}" --arg id "${id}" --arg release "${release}" --argjson listed "${listed}" "${RELEASE_MANIFEST}"'
      manifest_source as $source | $source.revision as $revision |
      # A Git commit, or a console preset'"'"'s digest (ADR-0116).
      (if $source.kind == "panel" then "^[0-9a-f]{64}$" else "^[0-9a-f]{40}$" end) as $shape |
      select(manifest_game($legacy_game) == $game and .release == $release and manifest_preset == $id
        and ($revision | type == "string" and test($shape)) and (.created_at | type == "string"))
      | {id: $id, release: $release, created_at: .created_at, listed: $listed,
         revision: (if $source.kind == "panel" then {revision: $revision} else {source_commit: $revision} end)}
    ' "${manifest}" >>"${found}" || true
  done <<<"${listing}"
  # releases is oldest first: a build appends, and promotion offers only the
  # releases after a world's active one. Recovered releases are older than the
  # ones the catalog kept, so every list is ordered by its manifests' created_at.
  # A listed release without a manifest keeps its place at the front.
  # The ordering and the listing: lambdas/src/builder/release-recovery.ts.
  jq -s . "${found}" >"${found}.json"
  node "${builder_cli}" recover-releases "${catalog}" "${found}.json" "${catalog}.discovered" >/dev/null
  mv -- "${catalog}.discovered" "${catalog}"
}
discover_published_releases

# Holder first (ADR-0080): every release the catalog lists is held before the
# catalog is written. A failure stops here, and the old catalog stays.
hold_catalog_releases "${catalog}" "${game}"

aws s3api put-object \
  --bucket "${RELEASE_BUCKET}" \
  --key "${catalog_key}" \
  --body "${catalog}" \
  --server-side-encryption AES256 \
  --content-type application/json \
  >/dev/null

printf 'result=preset_catalog_ready\n'
printf 'game=%s\n' "${game}"
printf 'source_kind=%s\n' "${CONFIG_SOURCE_KIND}"
printf 'source_revision=%s\n' "${source_revision}"
printf 'config_commit=%s\n' "${source_revision}"
printf 'presets=%s\n' "${#profiles[@]}"
printf 'catalog_key=%s\n' "${catalog_key}"
