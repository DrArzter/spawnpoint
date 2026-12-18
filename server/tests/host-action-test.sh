#!/usr/bin/env bash

# The host action entry (ADR-0126): a fixed set of actions, each reported as
# key=value lines, and nothing a person typed ever reaches a shell.

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
fixture="$(mktemp -d /tmp/spawnpoint-host-action-test.XXXXXXXX)"
cleanup() {
  rm -rf -- "${fixture}"
}
trap cleanup EXIT

mkdir -p -- "${fixture}/bin"
cat >"${fixture}/bin/docker" <<'EOF'
#!/usr/bin/env bash

printf '%s\n' "$*" >>"${FAKE_DOCKER_CALLS}"
case "$1" in
  ps)
    if [[ "$*" == *"{{.Image}}"* ]]; then
      printf 'spawnpoint-world-minecraft-1\titzg/minecraft-server:2026.12\trunning\t3 hours ago\n'
    else
      printf 'spawnpoint-world-minecraft-1\n'
    fi
    ;;
  inspect) printf '%s\n' "${FAKE_STATE:-running}" ;;
  logs) printf 'joined with s3cret-Value1\n' ;;
  image) printf 'Total reclaimed space: 0B\n' ;;
  compose)
    for argument in "$@"; do
      case "${argument}" in
        config) exit 0 ;;
        ps) printf 'abc123\n'; exit 0 ;;
        exec) printf 'Saved the game\n'; exit 0 ;;
        restart) exit 0 ;;
      esac
    done
    exit 91
    ;;
  *) exit 90 ;;
esac
EOF
cat >"${fixture}/bin/aws" <<'EOF'
#!/usr/bin/env bash
# Keep the archive the script would have uploaded, so the test can open it.
for argument in "$@"; do
  [[ -f "${argument}" ]] && cp -- "${argument}" "${FAKE_UPLOAD}"
done
printf '%s\n' "$*" >"${FAKE_AWS_CALL}"
exit "${FAKE_AWS_STATUS:-0}"
EOF
cat >"${fixture}/bin/curl" <<'EOF'
#!/usr/bin/env bash
exit 7
EOF
chmod 0755 "${fixture}/bin/docker" "${fixture}/bin/aws" "${fixture}/bin/curl"

printf '12345.67 999.0\n' >"${fixture}/uptime"
printf 'MemTotal:       16000000 kB\nMemAvailable:    9000000 kB\n' >"${fixture}/meminfo"
printf 'RCON_PASSWORD=s3cret-Value1\nBACKUP_BUCKET=spawnpoint-backups-test\nAWS_REGION=eu-central-1\n' >"${fixture}/runtime.env"

export PATH="${fixture}/bin:${PATH}"
export SERVER_PROJECT_DIRECTORY="${repository_root}/server"
export SERVER_COMPOSE_FILES="${repository_root}/server/compose.yaml:${repository_root}/server/compose.release.yaml"
export SERVER_ENV_FILE="${fixture}/runtime.env"
export HOST_PROC_UPTIME="${fixture}/uptime"
export HOST_PROC_MEMINFO="${fixture}/meminfo"
export OBJECT_CACHE_DIR="${fixture}/objects"
export FAKE_DOCKER_CALLS="${fixture}/docker-calls"
export FAKE_UPLOAD="${fixture}/upload.tar.gz"
export FAKE_AWS_CALL="${fixture}/aws-call"
host_action="${repository_root}/server/scripts/host-action.sh"

value() {
  awk -F= -v key="$1" '$1 == key { print substr($0, index($0, "=") + 1) }' <<<"$2"
}
fail() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}

# An action outside the fixed set, or none, is refused before anything runs.
for refused in "" "reboot" "report; id"; do
  set +e
  HOST_ACTION="${refused}" "${host_action}" >/dev/null 2>&1
  status=$?
  set -e
  [[ "${status}" == "2" ]] || fail "action '${refused}' exited ${status}"
done

# The report: what the host holds, each list on one line of JSON.
output="$(HOST_ACTION=report "${host_action}" 2>/dev/null)"
[[ "$(value result "${output}")" == "reported" ]] || fail "report: ${output}"
[[ "$(value uptime_seconds "${output}")" == "12345" ]] || fail "uptime: ${output}"
[[ "$(value memory_available_kb "${output}")" == "9000000" ]] || fail "memory: ${output}"
[[ "$(value image_id "${output}")" == "" ]] || fail "an image id without metadata: ${output}"
[[ "$(value containers "${output}" | jq -r '.[0].state')" == "running" ]] || fail "containers: ${output}"
value filesystems "${output}" | jq -e 'type == "array"' >/dev/null || fail "filesystems: ${output}"
[[ "$(printf '%s\n' "${output}" | grep -c -v '^[a-z_]*=')" == "0" ]] || fail "a line that is not key=value: ${output}"

# Restart: the world's game is saved and restarted in place.
: >"${FAKE_DOCKER_CALLS}"
output="$(HOST_ACTION=restart-game WORLD_ID=world SPAWNPOINT_SLOT='' "${host_action}" 2>/dev/null)"
[[ "$(value result "${output}")" == "restarted" && "$(value saved "${output}")" == "yes" ]] || fail "restart: ${output}"
grep -q 'compose .* restart ' "${FAKE_DOCKER_CALLS}" || fail "no compose restart: $(cat "${FAKE_DOCKER_CALLS}")"

# A world whose game does not run is not started by a restart.
: >"${FAKE_DOCKER_CALLS}"
set +e
output="$(FAKE_STATE=exited HOST_ACTION=restart-game WORLD_ID=world SPAWNPOINT_SLOT='' "${host_action}" 2>/dev/null)"
status=$?
set -e
[[ "${status}" == "3" && "$(value result "${output}")" == "not_running" ]] || fail "restart of a stopped game: ${status} ${output}"
if grep -q ' restart ' "${FAKE_DOCKER_CALLS}"; then fail "a stopped game was restarted"; fi

# A world id that could carry shell is refused before anything is loaded.
set +e
HOST_ACTION=restart-game WORLD_ID='world;id' SPAWNPOINT_SLOT='' "${host_action}" >/dev/null 2>&1
status=$?
set -e
[[ "${status}" == "2" ]] || fail "an unsafe world id exited ${status}"

# Free disk: images pulled in the last day and images in use stay.
: >"${FAKE_DOCKER_CALLS}"
output="$(HOST_ACTION=free-disk "${host_action}" 2>/dev/null)"
[[ "$(value result "${output}")" == "freed" ]] || fail "free-disk: ${output}"
grep -q 'image prune --all --force --filter until=24h' "${FAKE_DOCKER_CALLS}" || fail "prune: $(cat "${FAKE_DOCKER_CALLS}")"

# Diagnostics: an archive under the host's own prefix, with the env's secrets redacted.
key="diagnostics/i-0123456789abcdef0/20261218T120000-ab12cd34.tar.gz"
output="$(HOST_ACTION=diagnostics DIAGNOSTICS_KEY="${key}" "${host_action}" 2>/dev/null)"
[[ "$(value result "${output}")" == "uploaded" && "$(value key "${output}")" == "${key}" ]] || fail "diagnostics: ${output}"
grep -q "s3://spawnpoint-backups-test/${key}" "${FAKE_AWS_CALL}" || fail "upload target: $(cat "${FAKE_AWS_CALL}")"
mkdir -- "${fixture}/opened"
tar -C "${fixture}/opened" -xzf "${FAKE_UPLOAD}"
[[ -f "${fixture}/opened/diagnostics/container-spawnpoint-world-minecraft-1.log" ]] || fail "no container log in the archive"
if grep -rq 's3cret-Value1' "${fixture}/opened"; then fail "a secret reached the archive"; fi
grep -q '\[redacted\]' "${fixture}/opened/diagnostics/container-spawnpoint-world-minecraft-1.log" || fail "the log was not redacted"

# A key outside the host's prefix is refused; a failed upload says so.
set +e
HOST_ACTION=diagnostics DIAGNOSTICS_KEY="worlds/world/archives/x.tar.gz" "${host_action}" >/dev/null 2>&1
status=$?
output="$(FAKE_AWS_STATUS=1 HOST_ACTION=diagnostics DIAGNOSTICS_KEY="${key}" "${host_action}" 2>/dev/null)"
failed=$?
set -e
[[ "${status}" == "2" ]] || fail "a foreign key exited ${status}"
[[ "${failed}" == "3" && "$(value result "${output}")" == "upload_failed" ]] || fail "failed upload: ${failed} ${output}"

printf 'PASS host-action-test.sh\n'
