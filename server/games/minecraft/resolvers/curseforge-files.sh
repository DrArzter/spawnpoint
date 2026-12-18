#!/usr/bin/env bash

# Individual CurseForge files, one per line of the list, through the pinned
# mc-image-helper image, into <new-output-directory>/mods.

set -Eeuo pipefail

MODULE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../../../scripts/_common.sh
source "${MODULE_DIR}/../../../scripts/_common.sh"
# shellcheck source=../release/curseforge-key.sh
source "${MODULE_DIR}/../release/curseforge-key.sh"

readonly DEFAULT_RESOLVER_IMAGE="itzg/minecraft-server@sha256:7423a4cf59ec510a58294f853fc7b07cdf0a50c5bc4618ee172327d7913941eb"

list="${1:-}"
output_dir="${2:-}"
[[ -n "${list}" && -n "${output_dir}" ]] || die "usage: curseforge-files.sh <mods.list> <new-output-directory>"
require_command docker
[[ -n "${RESOLVE_GAME_VERSION:-}" && -n "${RESOLVE_LOADER_TYPE:-}" ]] ||
  die "RESOLVE_GAME_VERSION and RESOLVE_LOADER_TYPE are required"
curseforge_api_key

list="$(realpath -e -- "${list}")"
[[ -f "${list}" && ! -L "${list}" ]] || die "mod list must be a regular file: ${list}"
output_dir="$(realpath -m -- "${output_dir}")"
[[ ! -e "${output_dir}" && ! -L "${output_dir}" ]] || die "immutable resolver output already exists: ${output_dir}"
mkdir -p -- "${output_dir}"

# Only the list is mounted, read-only; the image writes nothing but the output.
docker run --rm \
  --user "$(id -u):$(id -g)" \
  --env CF_API_KEY \
  --volume "${list}:/input/mods.list:ro" \
  --volume "${output_dir}:/output" \
  --entrypoint mc-image-helper \
  "${RESOLVER_IMAGE:-${DEFAULT_RESOLVER_IMAGE}}" \
  curseforge-files \
    --disable-api-caching \
    --game-version "${RESOLVE_GAME_VERSION}" \
    --mod-loader "${RESOLVE_LOADER_TYPE}" \
    --output-directory /output \
    @/input/mods.list
