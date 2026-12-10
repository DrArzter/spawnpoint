#!/usr/bin/env bash

# Pins an image tag to its digest at build time (ADR-0116): a console preset
# names only a game version, and its release must still name one immutable
# image. Prints the image as <name>:<tag>@sha256:<digest>. Only Docker Hub.

set -Eeuo pipefail

image="${1:-}"
[[ "${image}" =~ ^docker\.io/([a-z0-9._-]+/[a-z0-9._-]+):([A-Za-z0-9._-]+)$ ]] || {
  printf 'error: pin-runtime-image.sh takes docker.io/<owner>/<name>:<tag>: %s\n' "${image}" >&2
  exit 2
}
repository="${BASH_REMATCH[1]}"
tag="${BASH_REMATCH[2]}"
registry="${RUNTIME_IMAGE_REGISTRY:-https://registry-1.docker.io}"
auth="${RUNTIME_IMAGE_AUTH:-https://auth.docker.io}"

token="$(curl -fsS --max-time 30 "${auth}/token?service=registry.docker.io&scope=repository:${repository}:pull" | jq -r '.token // empty')"
[[ -n "${token}" ]] || {
  printf 'error: no registry token for %s\n' "${repository}" >&2
  exit 1
}
# The index digest: the host pulls the one image for its own platform.
digest="$(curl -fsS --max-time 30 -I \
  -H "Authorization: Bearer ${token}" \
  -H 'Accept: application/vnd.oci.image.index.v1+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.list.v2+json' \
  -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
  "${registry}/v2/${repository}/manifests/${tag}" |
  tr -d '\r' | awk -F': ' 'tolower($1) == "docker-content-digest" { print $2 }')"
[[ "${digest}" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  printf 'error: the registry gave no digest for %s\n' "${image}" >&2
  exit 1
}
printf '%s@%s\n' "${image}" "${digest}"
