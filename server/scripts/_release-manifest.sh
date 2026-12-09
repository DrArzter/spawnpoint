#!/usr/bin/env bash

# The release manifest reader for scripts (ADR-0116). A filter that reads a
# manifest starts with ${RELEASE_MANIFEST} and runs through release_manifest_jq,
# which takes the same arguments as jq:
#   release_manifest_jq -r "${RELEASE_MANIFEST} server_files[] | .path" manifest.json
#
# shellcheck shell=bash

# shellcheck disable=SC2034 # read by the scripts that source this file
RELEASE_MANIFEST='include "release-manifest";'
RELEASE_MANIFEST_LIBRARY="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

release_manifest_jq() {
  jq -L "${RELEASE_MANIFEST_LIBRARY}" "$@"
}
