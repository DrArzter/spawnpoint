#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_SERVER_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
SERVER_DIR="$(realpath -m -- "${SERVER_PROJECT_DIRECTORY:-${DEFAULT_SERVER_DIR}}")"
ENV_FILE="$(realpath -m -- "${SERVER_ENV_FILE:-${SERVER_DIR}/.env}")"
# No default: a service belongs to a game, so the caller names it or loads the
# game adapter, which exports SERVER_COMPOSE_SERVICE (configure_game_compose).
SERVICE="${SERVER_COMPOSE_SERVICE:-}"

declare -a COMPOSE_FILES=()
if [[ -n "${SERVER_COMPOSE_FILES:-}" ]]; then
  IFS=':' read -r -a configured_compose_files <<<"${SERVER_COMPOSE_FILES}"
  for compose_file in "${configured_compose_files[@]}"; do
    [[ -n "${compose_file}" ]] || continue
    COMPOSE_FILES+=("$(realpath -m -- "${compose_file}")")
  done
else
  COMPOSE_FILES+=("$(realpath -m -- "${SERVER_COMPOSE_FILE:-${SERVER_DIR}/compose.yaml}")")
fi

(( ${#COMPOSE_FILES[@]} > 0 )) || {
  printf 'error: SERVER_COMPOSE_FILES did not contain a Compose file\n' >&2
  exit 1
}

log() {
  printf '%s\n' "$*" >&2
}

die() {
  log "error: $*"
  exit 1
}

# How long a builder step took, for the build log. stderr keeps the result
# lines on stdout parseable; the first call counts from the script's start.
step_timing() {
  local now="${SECONDS}"
  printf 'timing step=%s seconds=%s\n' "$1" "$(( now - ${STEP_TIMING_MARK:-0} ))" >&2
  STEP_TIMING_MARK="${now}"
}

require_command() {
  local name="$1"
  command -v "${name}" >/dev/null 2>&1 || die "required command not found: ${name}"
}

# Compose interpolates the values it reads from an env file, so a value holding
# a dollar sign is read as a reference to a variable nobody set: the value
# reaches the container blank and every single invocation prints a warning for
# it. A CurseForge key is a bcrypt-shaped string, which is three such
# references, and the warnings have been loud enough to fill the 24,000
# characters SSM returns and to sit under every line of the panel's console.
#
# The host's own scripts read the same file and need the value as written, so
# the escaped form is made for Compose alone, beside the file it comes from and
# refreshed whenever that file is newer. Writing it is a convenience, not a
# contract: where the directory is read-only the raw file is used, and the only
# cost is the warnings coming back.
compose_env_file() {
  local escaped="${ENV_FILE}.compose" staged
  if [[ -f "${escaped}" && "${escaped}" -nt "${ENV_FILE}" ]]; then
    printf '%s\n' "${escaped}"
    return 0
  fi
  staged="$(mktemp "${ENV_FILE}.compose.XXXXXX" 2>/dev/null)" || {
    printf '%s\n' "${ENV_FILE}"
    return 0
  }
  if ! sed 's/\$/$$/g' -- "${ENV_FILE}" >"${staged}" || ! chmod 0600 -- "${staged}" ||
    ! mv -f -- "${staged}" "${escaped}"; then
    rm -f -- "${staged}"
    printf '%s\n' "${ENV_FILE}"
    return 0
  fi
  printf '%s\n' "${escaped}"
}

compose() {
  local args=(--project-directory "${SERVER_DIR}")
  # A placed session is its own Compose project, named for its world, so two
  # sessions on one host never share a container name or a volume. Unset keeps
  # Compose's own default, the directory's name, exactly as before.
  if [[ -n "${SERVER_COMPOSE_PROJECT:-}" ]]; then
    args+=(--project-name "${SERVER_COMPOSE_PROJECT}")
  fi

  for compose_file in "${COMPOSE_FILES[@]}"; do
    args+=(-f "${compose_file}")
  done

  if [[ -f "${ENV_FILE}" ]]; then
    args+=(--env-file "$(compose_env_file)")
  fi

  docker compose "${args[@]}" "$@"
}

# Standard input with every secret of the .env replaced, for any game log that
# leaves the host: an image may print its own arguments, passwords included.
redact_secrets() {
  if [[ ! -r "${ENV_FILE}" ]]; then
    cat
    return 0
  fi
  awk -v env_file="${ENV_FILE}" '
    BEGIN {
      while ((getline line < env_file) > 0) {
        at = index(line, "=")
        if (at < 2) continue
        key = substr(line, 1, at - 1)
        value = substr(line, at + 1)
        if (value ~ /^".*"$/ || value ~ /^\x27.*\x27$/) value = substr(value, 2, length(value) - 2)
        if (key ~ /(PASSWORD|SECRET|TOKEN|_KEY)$/ && length(value) >= 6) secrets[++count] = value
      }
    }
    {
      for (i = 1; i <= count; i++) {
        while ((found = index($0, secrets[i])) > 0) {
          $0 = substr($0, 1, found - 1) "[redacted]" substr($0, found + length(secrets[i]))
        }
      }
      print
    }'
}

validate_compose() {
  require_command docker
  local compose_file
  for compose_file in "${COMPOSE_FILES[@]}"; do
    [[ -f "${compose_file}" ]] || die "Compose file does not exist: ${compose_file}"
  done

  local reason
  if ! reason="$(compose config --quiet 2>&1)"; then
    # Compose's own first line names the cause, such as a missing variable; it
    # names keys, not their values.
    reason="$(printf '%s\n' "${reason}" | sed -n '/[^[:space:]]/{p;q;}' | cut -c1-300)"
    die "Compose configuration is invalid (${reason:-no reason given}); check the configured Compose files and ${ENV_FILE}"
  fi
}

require_service() {
  [[ -n "${SERVICE}" ]] || die "no Compose service: set SERVER_COMPOSE_SERVICE or load a game adapter (resolve_game, configure_game_compose)"
}

# User namespace remapping (ADR-0122). With `userns-remap` on, a container's
# uid N is host uid OFFSET+N, and a container can own only files in that range.
# The offset is dockremap's subordinate range; 0 means no remapping.
userns_offset() {
  if [[ -z "${USERNS_OFFSET:-}" ]]; then
    USERNS_OFFSET=0
    if docker info --format '{{range .SecurityOptions}}{{println .}}{{end}}' 2>/dev/null | grep -q '^name=userns'; then
      USERNS_OFFSET="$(awk -F: '$1 == "dockremap" { print $2; exit }' "${SUBUID_FILE:-/etc/subuid}")"
      [[ "${USERNS_OFFSET}" =~ ^[1-9][0-9]*$ ]] || die "userns-remap is on, but dockremap has no range in ${SUBUID_FILE:-/etc/subuid}"
    fi
  fi
  printf '%s\n' "${USERNS_OFFSET}"
}

# Moves every file under each folder into the container's range, keeping its
# owner as the container sees it: host uid N becomes OFFSET+N, so the game's
# own start finds the files it would have found without remapping. Files
# already in the range stay, so a second call changes nothing. A hard-linked
# file is left alone: it is a shared object-cache entry, not the world's.
hand_to_containers() {
  local offset dir uid gid to_uid to_gid
  offset="$(userns_offset)"
  (( offset > 0 )) || return 0
  for dir in "$@"; do
    [[ -d "${dir}" ]] || continue
    while read -r uid gid; do
      to_uid="${uid}" to_gid="${gid}"
      (( uid < 65536 )) && to_uid=$((uid + offset))
      (( gid < 65536 )) && to_gid=$((gid + offset))
      find "${dir}" -xdev \( -type d -o -links 1 \) -uid "${uid}" -gid "${gid}" \
        -exec chown -h "${to_uid}:${to_gid}" {} + || die "could not hand ${dir} to the containers' range"
    done < <(find "${dir}" -xdev \( -type d -o -links 1 \) \( -uid -65536 -o -gid -65536 \) -printf '%U %G\n' | sort -u)
  done
}

container_id() {
  require_service
  validate_compose
  # `docker compose ps -q` hides stopped containers. Lifecycle checks need to
  # distinguish an existing `exited` container from one that was never created.
  compose ps --all --quiet "${SERVICE}"
}

container_state() {
  local id
  if ! id="$(container_id)"; then
    die "could not inspect Compose service ${SERVICE}"
  fi

  if [[ -z "${id}" ]]; then
    printf 'absent\n'
    return 0
  fi

  docker inspect --format '{{.State.Status}}' "${id}"
}

container_health() {
  local id
  if ! id="$(container_id)"; then
    die "could not inspect Compose service ${SERVICE}"
  fi

  if [[ -z "${id}" ]]; then
    printf 'none\n'
    return 0
  fi

  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${id}"
}

rcon() {
  require_service
  validate_compose
  compose exec -T "${SERVICE}" rcon-cli "$@"
}
