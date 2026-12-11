#!/usr/bin/env bash
# hand_to_containers (ADR-0122): with userns-remap on, a world's files move into
# the containers' range and keep their owner as a container sees it.

set -Eeuo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
fixture="$(mktemp -d /tmp/spawnpoint-userns-handover-test.XXXXXXXX)"
cleanup() {
  rm -rf -- "${fixture}"
}
trap cleanup EXIT

[[ "${EUID}" -eq 0 ]] || { printf 'result=skipped_not_root\n'; exit 0; }

mkdir -p -- "${fixture}/bin" "${fixture}/world/data/region" "${fixture}/cache"
cat >"${fixture}/bin/docker" <<'FAKE'
#!/usr/bin/env bash
[[ "$1" == "info" ]] && printf '%s\n' ${FAKE_SECURITY_OPTIONS:-name=seccomp,profile=builtin}
FAKE
chmod 0755 "${fixture}/bin/docker"
export PATH="${fixture}/bin:${PATH}"
printf 'ec2-user:100000:65536\ndockremap:165536:65536\n' >"${fixture}/subuid"
export SUBUID_FILE="${fixture}/subuid"

world="${fixture}/world/data"
printf 'level\n' >"${world}/level.dat"
printf 'chunk\n' >"${world}/region/r.0.0.mca"
chown -R 1000:1000 "${world}"
printf 'restored by the host\n' >"${world}/restored.txt"
printf 'already shifted\n' >"${world}/shifted.txt"
chown 166536:166536 "${world}/shifted.txt"
printf 'object\n' >"${fixture}/cache/object"
ln -- "${fixture}/cache/object" "${world}/linked.jar"
ln -s -- level.dat "${world}/link-to-level"
chown -h 1000:1000 "${world}/link-to-level"

owners() {
  find "${world}" -printf '%P %U:%G\n' | sort
}

run_handover() {
  bash -c '
    set -Eeuo pipefail
    repository="$1" folder="$2"
    die() { printf "error: %s\n" "$*" >&2; exit 1; }
    source <(sed -n "/^userns_offset()/,/^container_id()/p" "${repository}/server/scripts/_common.sh" | sed "\$d")
    hand_to_containers "${folder}" "${folder}/missing-folder"
  ' _ "${repository_root}" "${world}"
}

# Without remapping nothing moves.
before="$(owners)"
run_handover
[[ "$(owners)" == "${before}" ]] || { printf 'FAIL: a host without remapping changed owners\n' >&2; exit 1; }

# With remapping: uid N becomes 165536+N; the shifted file and the hard link stay.
export FAKE_SECURITY_OPTIONS='name=seccomp,profile=builtin name=userns name=cgroupns'
run_handover
expected=" 166536:166536
level.dat 166536:166536
link-to-level 166536:166536
linked.jar 0:0
region 166536:166536
region/r.0.0.mca 166536:166536
restored.txt 165536:165536
shifted.txt 166536:166536"
[[ "$(owners)" == "${expected}" ]] || {
  printf 'FAIL: unexpected owners after the hand-over\nactual:\n%s\nexpected:\n%s\n' "$(owners)" "${expected}" >&2
  exit 1
}
[[ "$(stat --format '%u' -- "${fixture}/cache/object")" == "0" ]] || { printf 'FAIL: the cache object changed owner\n' >&2; exit 1; }

# A second run changes nothing.
after="$(owners)"
run_handover
[[ "$(owners)" == "${after}" ]] || { printf 'FAIL: a second hand-over changed owners\n' >&2; exit 1; }

# Remapping on but no dockremap range is an error, never a silent no-op.
printf 'ec2-user:100000:65536\n' >"${SUBUID_FILE}"
if run_handover 2>/dev/null; then
  printf 'FAIL: a missing dockremap range was accepted\n' >&2
  exit 1
fi

printf 'result=passed\n'
