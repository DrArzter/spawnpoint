#!/usr/bin/env bash

# Addons on top of a resolved modpack (ADR-0077): resolved, checked against the
# pack, then merged into the dispatcher's stage. The server set
# (<stage>/download) gets both and server addons and the top-level config; the
# client side waits in <stage>/addons for the release version, which only
# build-profile-release.sh knows; client-only addons also go to
# <stage>/client-mods. Prints addons=<count>.

set -Eeuo pipefail

MODULE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../../../scripts/_common.sh
source "${MODULE_DIR}/../../../scripts/_common.sh"

addons_file="${1:-}"
profile_directory="${2:-}"
stage="${3:-}"
[[ -n "${addons_file}" && -n "${profile_directory}" && -n "${stage}" ]] ||
  die "usage: add-addons.sh <addons.json> <profile-directory> <stage>"

step_timing() {
  local now="${SECONDS}"
  printf 'timing step=%s seconds=%s\n' "$1" "$(( now - ${STEP_TIMING_MARK:-0} ))" >&2
  STEP_TIMING_MARK="${now}"
}

download_stage="${stage}/download"
resolved="${stage}/addons-resolved"
sidecar="${stage}/addons"
bash "${MODULE_DIR}/resolve-addons.sh" "${addons_file}" "${profile_directory}" "${resolved}" >&2
step_timing addons
bash "${MODULE_DIR}/check-mod-set.sh" "${download_stage}" "${resolved}" >&2
step_timing mod_set_check
mkdir -p -- "${sidecar}/client/mods" "${sidecar}/client/overrides"
while IFS= read -r -d '' jar; do
  cp -- "${jar}" "${download_stage}/mods/"
done < <(find "${resolved}/both" "${resolved}/server" -maxdepth 1 -type f -name '*.jar' -print0)
while IFS= read -r -d '' jar; do
  cp -- "${jar}" "${sidecar}/client/mods/"
done < <(find "${resolved}/both" "${resolved}/client" -maxdepth 1 -type f -name '*.jar' -print0)
if [[ -n "$(find "${resolved}/client" -maxdepth 1 -type f -name '*.jar' -print -quit)" ]]; then
  mkdir -p -- "${stage}/client-mods"
  cp -- "${resolved}/client/"*.jar "${stage}/client-mods/"
fi
if [[ -d "${resolved}/config" ]]; then
  for root in config defaultconfigs kubejs scripts global_packs openloader; do
    [[ -d "${resolved}/config/${root}" ]] || continue
    mkdir -p -- "${download_stage}/overrides/${root}" "${sidecar}/client/overrides/${root}"
    cp -R -- "${resolved}/config/${root}/." "${download_stage}/overrides/${root}/"
    cp -R -- "${resolved}/config/${root}/." "${sidecar}/client/overrides/${root}/"
  done
  [[ ! -d "${resolved}/config/client" ]] || cp -R -- "${resolved}/config/client/." "${sidecar}/client/overrides/"
fi
mv -- "${download_stage}/client.zip" "${sidecar}/upstream-client.zip"
cp -- "${resolved}/addons-lock.json" "${resolved}/mod-index.json" "${sidecar}/"
printf 'addons=%s\n' "$(jq '.mods | length' "${resolved}/addons-lock.json")"
