#!/usr/bin/env bash

# A stop succeeds only when this world's archive is verified on the host it
# ran on (ADR-0073). A game that is already stopped is not proof of a backup:
# an earlier attempt may have failed its upload, or the stop may have reached a
# host that never held the world. Stubbed docker, the fake S3 of the backup tests.

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
scripts="${repository_root}/server/scripts"
fixture="$(mktemp -d /tmp/spawnpoint-stop-gate-test.XXXXXXXX)"
cleanup() {
  rm -rf -- "${fixture}"
}
trap cleanup EXIT

world_id="minecraft-gate-1a2b3c4d"
generation="gen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
mkdir -p -- "${fixture}/bin" "${fixture}/s3/backups" "${fixture}/states"
export PATH="${fixture}/bin:${PATH}"
export FAKE_S3_ROOT="${fixture}/s3"
export FAKE_STATES_DIR="${fixture}/states"
export FAIL_UPLOADS="${fixture}/fail-uploads"
export BACKUP_BUCKET=backups
export AWS_REGION=eu-central-1

# The fake S3, with a switch that makes every upload fail.
cat >"${fixture}/bin/aws" <<STUB
#!/usr/bin/env bash
set -euo pipefail
if [[ -f "\${FAIL_UPLOADS}" && " \$* " == *" put-object "* ]]; then
  printf 'An error occurred (InternalError) when calling the PutObject operation\n' >&2
  exit 255
fi
exec "${repository_root}/server/tests/fake-aws" "\$@"
STUB
chmod 0755 "${fixture}/bin/aws"

# The reference table: release 1.2 is live, 4.9 is retiring and 5.0 is unknown. A backup holds the release it ran (ADR-0080).
export FAKE_DDB_FILE="${fixture}/refs.json"
printf '%s' '{"release#minecraft/industrial/1.2|meta":{"state":{"S":"live"},"holders":{"N":"0"}},"release#minecraft/industrial/4.9|meta":{"state":{"S":"retiring"},"holders":{"N":"0"}}}' >"${FAKE_DDB_FILE}"

# A fake container is a file named for its service, holding its state. The host
# has no other game, so the host-activity sensor reports idle.
cat >"${fixture}/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
args=("$@")
if [[ "${args[0]}" == "compose" ]]; then
  # The game's console: two players online, and every save succeeds.
  if [[ " ${args[*]} " == *" exec "* ]]; then
    case "${args[$((${#args[@]} - 1))]}" in
      list) printf 'There are 2 of a max of 20 players online: alex, sam\n' ;;
      flush) printf 'Saved the game\n' ;;
    esac
    exit 0
  fi
  service="${args[$((${#args[@]} - 1))]}"
  for arg in "${args[@]}"; do
    case "${arg}" in
      config) exit 0 ;;
      ps)
        [[ ! -f "${FAKE_STATES_DIR}/${service}" ]] || printf 'fake-%s\n' "${service}"
        exit 0
        ;;
      stop)
        for state_file in "${FAKE_STATES_DIR}"/*; do
          [[ ! -f "${state_file}" ]] || printf 'exited\n' >"${state_file}"
        done
        exit 0
        ;;
    esac
  done
  exit 64
fi
if [[ "${args[0]}" == "ps" ]]; then
  exit 0
fi
if [[ "${args[0]}" == "inspect" ]]; then
  cat "${FAKE_STATES_DIR}/${args[$((${#args[@]} - 1))]#fake-}"
  exit 0
fi
exit 64
STUB
chmod 0755 "${fixture}/bin/docker"

printf 'BACKUP_BUCKET=backups\nAWS_REGION=eu-central-1\n' >"${fixture}/runtime.env"
export SERVER_ENV_FILE="${fixture}/runtime.env"

jq --arg id "${world_id}" --arg generation "${generation}" '
  .worlds += [{
    id: $id, display_name: "Gate", profile_id: "industrial", game: "minecraft",
    connectivity: "zerotier", storage_layout: "generation", generation_id: $generation, release: "1.2"
  }]
' "${repository_root}/server/worlds/catalog.json" >"${fixture}/catalog.json"
export SPAWNPOINT_WORLD_CATALOG="${fixture}/catalog.json"

world_on() {
  printf '%s' "${fixture}/hosts/$1/${world_id}/generations/${generation}"
}

# One host's view: its own worlds directory and its own archive directory.
stop_on() {
  local host="$1"
  SPAWNPOINT_WORLDS_DIRECTORY="${fixture}/hosts/${host}" SERVER_BACKUP_DIR="${fixture}/archives/${host}" \
    WORLD_ID="${world_id}" "${scripts}/stop-session.sh"
}

play() {
  local directory="$1" level="$2"
  sleep 1 # archive names carry the second they were taken
  mkdir -p -- "${directory}/data/world"
  printf '%s\n' "${level}" >"${directory}/data/world/level.dat"
  return 0
}

recorded_key() {
  local directory="$1"
  jq -r '.key // "null"' "${directory}/.spawnpoint-archive.json"
}

result_of() {
  local output="$1"
  awk -F= '$1 == "result" { line = substr($0, index($0, "=") + 1) } END { print line }' <<<"${output}"
}

object_count() {
  find "${FAKE_S3_ROOT}/backups" -type f -name '*.tar.zst' | wc -l | tr -d ' '
}

SPAWNPOINT_WORLDS_DIRECTORY="${fixture}/hosts/a" "${scripts}/prepare-world.sh" "${world_id}" >/dev/null
a_world="$(world_on a)"

# --- a prepared wipe that never saved has nothing to lose ---
output="$(stop_on a)"
[[ "$(result_of "${output}")" == "already_stopped_and_backed_up" ]]
[[ "$(object_count)" == "0" ]]

# --- the game saved and exited, then the upload failed: the stop fails ---
play "${a_world}" "session one"
printf 'exited\n' >"${FAKE_STATES_DIR}/mc"
: >"${FAIL_UPLOADS}"
code=0
output="$(stop_on a 2>"${fixture}/failed-stop.err")" || code=$?
(( code != 0 ))
[[ "$(result_of "${output}")" == "" ]]
[[ "$(object_count)" == "0" ]]
[[ "$(recorded_key "${a_world}")" == "null" ]]

# --- the retry finds the game already stopped, and still archives and uploads ---
rm -f -- "${FAIL_UPLOADS}"
sleep 1
output="$(stop_on a)"
[[ "$(result_of "${output}")" == "session_stopped_and_backed_up" ]]
grep -qx 'host=idle' <<<"${output}"
[[ "$(object_count)" == "1" ]]
# The archive key an upload printed.
object_key_of() {
  local printed="$1"
  awk -F= '$1 == "object_key" { print substr($0, index($0, "=") + 1) }' <<<"${printed}"
}

uploaded="$(object_key_of "${output}")"
[[ -n "${uploaded}" && "$(recorded_key "${a_world}")" == "${uploaded}" ]]

# --- nothing changed since that upload: done, with no second archive ---
output="$(stop_on a)"
[[ "$(result_of "${output}")" == "already_stopped_and_backed_up" ]]
[[ "$(object_count)" == "1" ]]

# --- the game ran again and exited alone: the new progress is archived ---
play "${a_world}" "session two"
output="$(stop_on a)"
[[ "$(result_of "${output}")" == "session_stopped_and_backed_up" ]]
[[ "$(object_count)" == "2" ]]

# --- the archive names the release it ran: the wipe's origin without a pointer ---
metadata_of() {
  local key="$1"
  head -n 1 "${FAKE_S3_ROOT}/backups/${key}.fake-metadata"
}
second="$(object_key_of "${output}")"
[[ "$(metadata_of "${second}")" == *",release=1.2,release-source=generation" ]]

# --- after a promotion, the active release on the wipe's pointer (ADR-0052) ---
pointer_dir="${FAKE_S3_ROOT}/releases/worlds/${world_id}/generations/${generation}"
mkdir -p -- "${pointer_dir}"
jq -n --arg world "${world_id}" --arg generation "${generation}" '{
  schema_version: 2, world_id: $world, generation_id: $generation,
  desired_release: "4.9", active_release: "4.9",
  updated_at: "2026-11-22T00:00:00Z", updated_by: "promote-test", source: "promote-commit"
}' >"${pointer_dir}/release.json"
play "${a_world}" "session three"
output="$(RELEASE_BUCKET=releases stop_on a 2>"${fixture}/third.err")"
third="$(object_key_of "${output}")"
[[ "$(metadata_of "${third}")" == *",release=4.9,release-source=active" ]]

# --- a pointer that names no active release yet leaves the origin, marked as such ---
jq '.active_release = null' "${pointer_dir}/release.json" >"${pointer_dir}/release.next"
mv -- "${pointer_dir}/release.next" "${pointer_dir}/release.json"
play "${a_world}" "session four"
output="$(RELEASE_BUCKET=releases stop_on a)"
fourth="$(object_key_of "${output}")"
[[ "$(metadata_of "${fourth}")" == *",release=1.2,release-source=generation" ]]
[[ "$(object_count)" == "4" ]]

# --- each backup holds its release right after the upload, with its version id ---
holder_slots() {
  jq -r 'keys[] | select(contains("|hold#backup#"))' "${FAKE_DDB_FILE}"
}
for key in "${uploaded}" "${second}" "${fourth}"; do
  holder_slot="$(holder_slots | grep -F "release#minecraft/industrial/1.2|hold#backup#${key}#fake-version-" || true)"
  [[ -n "${holder_slot}" ]]
  [[ "$(jq -r --arg slot "${holder_slot}" '.[$slot].roles.SS[0]' "${FAKE_DDB_FILE}")" == "backup" ]]
done
[[ "$(jq -r '."release#minecraft/industrial/1.2|meta".holders.N' "${FAKE_DDB_FILE}")" == "3" ]]
# A release that is not live gets no holder, and the stop still succeeds with the backup in place.
if holder_slots | grep -qF "${third}"; then exit 1; fi
grep -q 'backup_holder_missing' "${fixture}/third.err"
grep -q 'is retiring' "${fixture}/third.err"

# --- a holder write that fails keeps the backup and the stop, and says so ---
play "${a_world}" "session five"
code=0
output="$(FAKE_DDB_FAIL=true stop_on a 2>"${fixture}/fifth.err")" || code=$?
[[ "${code}" == "0" ]]
[[ "$(result_of "${output}")" == "session_stopped_and_backed_up" ]]
[[ "$(object_count)" == "5" ]]
fifth="$(object_key_of "${output}")"
[[ "$(recorded_key "${a_world}")" == "${fifth}" ]]
grep -q "backup_holder_missing key=${fifth}" "${fixture}/fifth.err"
if holder_slots | grep -qF "${fifth}"; then exit 1; fi

# --- a host that never held the world refuses; it cannot vouch for the archive ---
code=0
output="$(stop_on b 2>"${fixture}/elsewhere.err")" || code=$?
[[ "${code}" == "6" ]]
[[ "$(result_of "${output}")" == "world_not_on_host" ]]
grep -q 'no data on this host' "${fixture}/elsewhere.err"
rm -f -- "${FAKE_STATES_DIR}/mc"
code=0
output="$(stop_on b 2>/dev/null)" || code=$?
[[ "${code}" == "6" ]]
[[ "$(object_count)" == "5" ]]

# --- players online: a stop refuses, and saves nothing ---
play "${a_world}" "session with players"
printf 'running\n' >"${FAKE_STATES_DIR}/mc"
before="$(object_count)"
code=0
stop_on a >/dev/null 2>"${fixture}/refused.err" || code=$?
(( code == 3 ))
grep -q 'refusing to stop while players are online' "${fixture}/refused.err"
[[ "$(cat "${FAKE_STATES_DIR}/mc")" == "running" && "$(object_count)" == "${before}" ]]

# --- a forced stop disconnects them, then saves and backs up as usual ---
output="$(SPAWNPOINT_STOP_PLAYERS=disconnect stop_on a)"
grep -qx 'players_disconnected=There are 2 of a max of 20 players online: alex, sam' <<<"${output}"
[[ "$(result_of "${output}")" == "session_stopped_and_backed_up" ]]
[[ "$(cat "${FAKE_STATES_DIR}/mc")" == "exited" && "$(object_count)" == "$((before + 1))" ]]

# --- an unknown policy is refused before anything runs ---
code=0
SPAWNPOINT_STOP_PLAYERS=kick stop_on a >/dev/null 2>"${fixture}/policy.err" || code=$?
(( code == 1 ))
grep -q 'must be refuse or disconnect' "${fixture}/policy.err"

printf 'stop-gate-test: ok\n'
