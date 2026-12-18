#!/usr/bin/env bash

# One fixed action on this host, asked for in the panel (ADR-0126). The SSM
# document `spawnpoint-host` runs this script and nothing else; HOST_ACTION
# names the action and no parameter carries free text.
#
#   report        what the host holds: uptime, memory, filesystems, containers
#   restart-game  save, then restart the game of WORLD_ID on SPAWNPOINT_SLOT
#   free-disk     remove unused container images and evict the object cache
#   diagnostics   upload an archive of the host's state to DIAGNOSTICS_KEY
#
# Every action prints `action=` and `result=`, then its own keys. A list is one
# line of JSON. Exit codes: 0 done; 2 invalid parameters; 3 the action could
# not be done (no game to restart, the upload failed).

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

action="${HOST_ACTION:-}"
case "${action}" in
  report | restart-game | free-disk | diagnostics) ;;
  *)
    printf 'error: HOST_ACTION must be report, restart-game, free-disk or diagnostics\n' >&2
    exit 2
    ;;
esac

runtime_env="${SERVER_ENV_FILE:-${SERVER_DIR}/.env}"
read_env_value() {
  local key="$1"
  [[ -f "${runtime_env}" ]] || return 1
  awk -F= -v key="${key}" '$1 == key { print substr($0, index($0, "=") + 1); found = 1; exit } END { if (!found) exit 1 }' \
    "${runtime_env}"
}

free_kb() {
  df -P -k -- "$1" | awk 'NR == 2 { print $4 }'
}

# Mounted filesystems that hold data, as one JSON line.
filesystems_json() {
  df -P -k -x tmpfs -x devtmpfs -x overlay -x squashfs 2>/dev/null |
    awk 'NR > 1 { printf "%s\t%s\t%s\n", $6, $3, $2 }' |
    jq -R -s -c 'split("\n") | map(select(length > 0) | split("\t") | { mount: .[0], usedKb: (.[1] | tonumber), sizeKb: (.[2] | tonumber) })'
}

containers_json() {
  docker ps --all --format '{{.Names}}\t{{.Image}}\t{{.State}}\t{{.RunningFor}}' |
    jq -R -s -c 'split("\n") | map(select(length > 0) | split("\t") | { name: .[0], image: .[1], state: .[2], runningFor: .[3] })'
}

host_report() {
  local uptime memory_total memory_available cache_kb image_id token
  uptime="$(awk '{ printf "%d", $1 }' "${HOST_PROC_UPTIME:-/proc/uptime}")"
  memory_total="$(awk '$1 == "MemTotal:" { print $2 }' "${HOST_PROC_MEMINFO:-/proc/meminfo}")"
  memory_available="$(awk '$1 == "MemAvailable:" { print $2 }' "${HOST_PROC_MEMINFO:-/proc/meminfo}")"
  cache_kb=0
  # shellcheck source=_object-cache.sh
  source "${SCRIPT_DIR}/_object-cache.sh"
  if [[ -d "$(object_cache_root)" ]]; then
    cache_kb="$(du -s -k -- "$(object_cache_root)" | awk '{ print $1 }')"
  fi
  # The image id from instance metadata; empty where there is none to ask.
  image_id=""
  if token="$(curl -s -f -m 2 -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' "${HOST_METADATA_URL:-http://169.254.169.254}/latest/api/token" 2>/dev/null)"; then
    image_id="$(curl -s -f -m 2 -H "X-aws-ec2-metadata-token: ${token}" "${HOST_METADATA_URL:-http://169.254.169.254}/latest/meta-data/ami-id" 2>/dev/null || true)"
  fi
  printf 'uptime_seconds=%s\n' "${uptime}"
  printf 'memory_total_kb=%s\n' "${memory_total}"
  printf 'memory_available_kb=%s\n' "${memory_available}"
  printf 'object_cache_kb=%s\n' "${cache_kb}"
  printf 'image_id=%s\n' "${image_id}"
  printf 'filesystems=%s\n' "$(filesystems_json)"
  printf 'containers=%s\n' "$(containers_json)"
}

restart_game() {
  [[ "${WORLD_ID:-}" =~ ^[a-z0-9][a-z0-9-]{0,31}$ && "${SPAWNPOINT_SLOT:-}" =~ ^([0-9]{1,3})?$ ]] || {
    printf 'error: restart-game needs WORLD_ID and SPAWNPOINT_SLOT\n' >&2
    exit 2
  }
  # shellcheck source=../games/_dispatch.sh
  source "${SERVER_DIR}/games/_dispatch.sh"
  resolve_game
  prepare_game_runtime
  configure_game_compose
  export SERVER_PROJECT_DIRECTORY="${SERVER_PROJECT_DIRECTORY:-${SERVER_DIR}}"
  # shellcheck source=_common.sh
  source "${SCRIPT_DIR}/_common.sh"

  if [[ "$(container_state)" != "running" ]]; then
    printf 'action=restart-game\nresult=not_running\nsaved=no\n'
    exit 3
  fi
  # A game that hangs may not answer the save; the restart is what it needs,
  # and the stop signal gives it the game's own grace period to save again.
  saved=no
  if declare -F game_save >/dev/null && game_save >/dev/null 2>&1; then
    saved=yes
  fi
  compose restart "${SERVICE}" >&2
  printf 'action=restart-game\nresult=restarted\nsaved=%s\n' "${saved}"
}

free_disk() {
  local before after keeps=() manifest release
  before="$(free_kb "${SERVER_DIR}")"
  # Only images no container uses, stopped ones included, so a kept world's
  # image stays; and none pulled in the last day, so a start in progress keeps its own.
  docker image prune --all --force --filter 'until=24h' >&2
  # Every release on this host keeps its files: the cache gives back only
  # what no release here names (evict-object-cache.sh).
  shopt -s nullglob
  for manifest in "${SERVER_DIR}"/releases/*/*/*/manifest.json; do
    release="${manifest#"${SERVER_DIR}/releases/"}"
    keeps+=(--keep "${release%/manifest.json}")
  done
  shopt -u nullglob
  evicted=yes
  "${SCRIPT_DIR}/evict-object-cache.sh" "${keeps[@]}" >&2 || evicted=no
  after="$(free_kb "${SERVER_DIR}")"
  printf 'action=free-disk\nresult=freed\nfreed_kb=%s\ncache_evicted=%s\n' "$((after > before ? after - before : 0))" "${evicted}"
}

diagnostics() {
  local key="${DIAGNOSTICS_KEY:-}" bucket region archive name file
  [[ "${key}" =~ ^diagnostics/i-[0-9a-f]{8,32}/[0-9A-Za-z-]{1,64}\.tar\.gz$ ]] || {
    printf 'error: DIAGNOSTICS_KEY must be an object under diagnostics/<host>/\n' >&2
    exit 2
  }
  bucket="${BACKUP_BUCKET:-$(read_env_value BACKUP_BUCKET || true)}"
  region="${AWS_REGION:-$(read_env_value AWS_REGION || true)}"
  [[ "${bucket}" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ && "${region}" =~ ^[a-z]{2}-[a-z]+-[0-9]+$ ]] || {
    printf 'error: the runtime environment names no backup bucket or region\n' >&2
    exit 2
  }
  # shellcheck source=_common.sh
  source "${SCRIPT_DIR}/_common.sh"

  # Global, because the trap runs after this function has returned.
  work="$(mktemp -d)"
  trap 'rm -rf -- "${work}"' EXIT
  mkdir -- "${work}/diagnostics"
  host_report >"${work}/diagnostics/report.txt" 2>&1 || true
  df -P -h >"${work}/diagnostics/df.txt" 2>&1 || true
  free -m >"${work}/diagnostics/memory.txt" 2>&1 || true
  docker ps --all >"${work}/diagnostics/containers.txt" 2>&1 || true
  journalctl --no-pager --since '-6 hours' -n 2000 -u docker -u amazon-ssm-agent -u 'spawnpoint*' \
    >"${work}/diagnostics/journal.txt" 2>&1 || true
  while read -r name; do
    [[ "${name}" =~ ^[A-Za-z0-9_.-]+$ ]] || continue
    docker logs --tail 500 "${name}" >"${work}/diagnostics/container-${name}.log" 2>&1 || true
  done < <(docker ps --all --format '{{.Names}}')
  # The runtime env is read to redact its secrets from the logs, never copied.
  for file in "${work}"/diagnostics/*; do
    redact_secrets <"${file}" >"${file}.redacted"
    mv -- "${file}.redacted" "${file}"
  done
  archive="${work}/diagnostics.tar.gz"
  tar -C "${work}" -czf "${archive}" diagnostics
  if ! aws --region "${region}" --no-cli-pager s3 cp --only-show-errors "${archive}" "s3://${bucket}/${key}" >&2; then
    printf 'action=diagnostics\nresult=upload_failed\nkey=%s\nbytes=0\n' "${key}"
    exit 3
  fi
  printf 'action=diagnostics\nresult=uploaded\nkey=%s\nbytes=%s\n' "${key}" "$(wc -c <"${archive}" | tr -d ' ')"
}

case "${action}" in
  report)
    printf 'action=report\nresult=reported\n'
    host_report
    ;;
  restart-game) restart_game ;;
  free-disk) free_disk ;;
  diagnostics) diagnostics ;;
esac
