#!/usr/bin/env bash
# pin-runtime-image.sh names an image by its tag's index digest, and refuses what it cannot pin.
set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
script="${repository_root}/server/scripts/pin-runtime-image.sh"
fixture="$(mktemp -d)"
trap 'rm -rf -- "${fixture}"' EXIT
mkdir -p -- "${fixture}/bin"
digest="sha256:$(printf 'a%.0s' {1..64})"

cat >"${fixture}/bin/curl" <<FAKE
#!/usr/bin/env bash
url="\${*: -1}"
case "\${url}" in
  *"/token?"*"repository:factoriotools/factorio:pull") printf '{"token":"t"}' ;;
  *"/v2/factoriotools/factorio/manifests/2.0.77")
    [[ " \$* " == *" -I "* && " \$* " == *"Authorization: Bearer t"* ]] || exit 22
    printf 'HTTP/1.1 200 OK\r\nDocker-Content-Digest: ${digest}\r\n\r\n' ;;
  *"/v2/factoriotools/factorio/manifests/"*) printf 'HTTP/1.1 200 OK\r\n\r\n' ;;
  *) exit 22 ;;
esac
FAKE
chmod +x "${fixture}/bin/curl"

pinned="$(PATH="${fixture}/bin:${PATH}" "${script}" docker.io/factoriotools/factorio:2.0.77)"
[[ "${pinned}" == "docker.io/factoriotools/factorio:2.0.77@${digest}" ]] || {
  printf 'unexpected pin: %s\n' "${pinned}" >&2
  exit 1
}

expect_failure() {
  local label="$1"
  shift
  if PATH="${fixture}/bin:${PATH}" "$@" >/dev/null 2>&1; then
    printf 'expected failure: %s\n' "${label}" >&2
    exit 1
  fi
}
expect_failure "a tag the registry gives no digest for" "${script}" docker.io/factoriotools/factorio:9.9.9
expect_failure "an image outside Docker Hub" "${script}" ghcr.io/factoriotools/factorio:2.0.77
expect_failure "an image already pinned" "${script}" "docker.io/factoriotools/factorio:2.0.77@${digest}"
expect_failure "an image without a tag" "${script}" docker.io/factoriotools/factorio

printf 'pin runtime image test passed\n'
