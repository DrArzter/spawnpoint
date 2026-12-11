#!/usr/bin/env bash

# The whole evidence ladder's local rungs, as one command. Everything here
# runs without AWS credentials and cannot create resources; the AWS acceptance
# rung stays in the runbook where it belongs. Requires docker and node.
#
#   scripts/check.sh          run everything
#   scripts/check.sh fast     skip the terraform container (the slowest rung)
#   scripts/check.sh static   markdown, workflow and shell checks
#   scripts/check.sh app      Lambda tests and builds, web build, and MCP adapter
#   scripts/check.sh server   container and compose server suites
#   scripts/check.sh lambda-build | lambda-test-shard INDEX COUNT | web | mcp
#   scripts/check.sh ui       the UI gate: the demo build in headless Chrome
#   scripts/check.sh server-suite-shard INDEX COUNT | server-host
#   scripts/check.sh terraform

set -Eeuo pipefail

REPOSITORY_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "${REPOSITORY_ROOT}"
mode="${1:-full}"

TERRAFORM_IMAGE="hashicorp/terraform:1.15.8"
ALPINE_IMAGE="alpine:3.20"

failures=()
step() {
  local name="$1"
  shift
  printf '==> %s\n' "${name}"
  if "$@"; then
    printf 'ok  %s\n' "${name}"
  else
    printf 'FAIL %s\n' "${name}"
    failures+=("${name}")
  fi
}

check_links() {
  python3 scripts/check-links.py
}

check_shell() {
  docker run --rm -v "${REPOSITORY_ROOT}:/repo:ro" "${ALPINE_IMAGE}" sh -c '
    apk add -q shellcheck >/dev/null
    cd /repo
    shellcheck -x -S warning \
      server/scripts/*.sh server/connectivity/*.sh server/games/_dispatch.sh server/games/*/game.sh \
      scripts/*.sh scripts/config-sources/*.sh server/tests/*.sh server/user-data.sh'
}

check_workflows() {
  python3 scripts/check-workflows.py
}

check_deployment_plan() {
  python3 -m unittest discover -s scripts/tests -p '*_test.py'
}

# The tests run on Node's own type stripping, which checks nothing: a test file
# with seven type errors passed this rung for a week. `tsc` is the rung that
# would have refused it, so it runs here rather than only on somebody's laptop.
check_node() {
  (cd lambdas && npm run typecheck && npm test)
}

check_lambda_typecheck() {
  (cd lambdas && npm run typecheck)
}

check_lambda_test_shard() {
  local index="$1" count="$2" file position=0
  local selected=()
  for file in lambdas/test/*.test.ts; do
    if (( position % count == index )); then
      selected+=("${file#lambdas/}")
    fi
    (( position += 1 ))
  done
  if (( ${#selected[@]} == 0 )); then
    printf 'Lambda test shard %s/%s has no files\n' "${index}" "${count}" >&2
    return 2
  fi
  (cd lambdas && node --test "${selected[@]}")
}

check_web() {
  (cd web && npm test && npm run build)
}

check_mcp() {
  (cd mcp && npm test)
}

# The UI gate (web/tools/ui-audit): the demo build, served here and probed in
# headless Chrome in both skins: pages at both sides of every step and on a
# 40px stride, every dialog, panel and menu opened, both themes, and the
# stress fixture. It fails on a finding web/tools/ui-audit/accepted.txt does
# not list. UI_BASE (a commit) skips it when nothing under web/ and none of
# this gate's own wiring (ui_wiring) changed since then; UI_PORT serves elsewhere than 4173; UI_ADVISE=1
# also writes the advisory report with screenshots to web/out/ui-audit.
# The gate's own wiring at one commit: these functions here and the ui job in
# check.yml. A change elsewhere in either file does not rerun the gate.
ui_wiring() {
  local commit="$1"
  git show "${commit}:scripts/check.sh" | awk '/^ui_wiring\(\) \{$/ { inside = 1 } inside { print } inside && /^}$/ && ++ended == 3 { exit }'
  git show "${commit}:.github/workflows/check.yml" | awk '/^  ui:$/ { inside = 1; print; next } inside && /^  [A-Za-z0-9_-]+:$/ { exit } inside { print }'
}

ui_changed() {
  local changed base_wiring head_wiring merge_base
  [[ -n "${UI_BASE:-}" ]] || return 0
  # A base git cannot compare with runs the gate rather than skipping it.
  merge_base="$(git merge-base "${UI_BASE}" HEAD)" || return 0
  changed="$(git diff --name-only "${merge_base}" HEAD -- web)" || return 0
  [[ -z "${changed}" ]] || return 0
  base_wiring="$(ui_wiring "${merge_base}")" || return 0
  head_wiring="$(ui_wiring HEAD)" || return 0
  [[ "${base_wiring}" != "${head_wiring}" ]]
}

check_ui() {
  local port="${UI_PORT:-4173}" server status=0
  if ! ui_changed; then
    printf 'no change under web/ since %s; the UI gate has nothing to check\n' "${UI_BASE}"
    return 0
  fi
  (cd web && npm run build >/dev/null)
  if [[ -z "${CHROME_BIN:-}" ]]; then
    CHROME_BIN="$(command -v google-chrome || command -v chromium || true)"
    [[ -z "${CHROME_BIN}" ]] || export CHROME_BIN
  fi
  (cd web && node tools/ui-audit/audit.mjs --self-test) || return 1
  (cd web && exec npx vite preview --host 127.0.0.1 --port "${port}" --strictPort >/dev/null 2>&1) &
  server=$!
  local up=0
  for _ in $(seq 1 50); do
    if curl -fs "http://127.0.0.1:${port}/" >/dev/null; then up=1; break; fi
    sleep 0.2
  done
  if (( ! up )); then
    printf 'the demo build did not answer on port %s\n' "${port}" >&2
    kill "${server}" 2>/dev/null || true
    return 1
  fi
  local flags=(--gate)
  [[ "${UI_ADVISE:-}" != "1" ]] || flags+=(--advise)
  (cd web && node tools/ui-audit/audit.mjs "${flags[@]}" "http://127.0.0.1:${port}") || status=$?
  kill "${server}" 2>/dev/null || true
  return "${status}"
}

# The bot, notifier and access-api roots archive lambdas/dist/*, so a Terraform
# plan needs the bundles to exist. Building them here rather than in CI keeps
# the ladder identical in both places, which is the whole point of one command.
check_lambda_bundles() {
  (cd lambdas && npm run build)
}

check_server_suite() {
  local index="${1:-0}" count="${2:-1}"
  docker run --rm -v "${REPOSITORY_ROOT}:/repo:ro" \
    -e SHARD_INDEX="${index}" -e SHARD_COUNT="${count}" "${ALPINE_IMAGE}" sh -c '
    apk add -q bash coreutils findutils diffutils tar zstd jq util-linux openssl curl zip unzip python3 git rsync nodejs >/dev/null
    fail=0; position=0; selected=0
    for t in /repo/server/tests/*-test.sh; do
      name="$(basename "$t")"
      # compose-bindings needs the real docker compose; it runs on the host below.
      [ "$name" = "compose-bindings-test.sh" ] && continue
      # object-cache-mount runs containers of its own; it runs on the host below.
      [ "$name" = "object-cache-mount-test.sh" ] && continue
      slot=$((position % SHARD_COUNT)); position=$((position + 1))
      [ "$slot" -eq "$SHARD_INDEX" ] || continue
      selected=$((selected + 1))
      if bash "$t" >"/tmp/${name}.log" 2>&1; then
        echo "PASS ${name}"
      else
        echo "FAIL ${name}"; tail -8 "/tmp/${name}.log"; fail=1
      fi
    done
    [ "$selected" -gt 0 ] || exit 2
    exit $fail'
}

validate_shard() {
  local index="${1:-}" count="${2:-}"
  if [[ $# -eq 2 && "${index}" =~ ^[0-9]+$ && "${count}" =~ ^[1-9][0-9]*$ ]] && (( index < count )); then
    return 0
  else
    printf 'usage: scripts/check.sh {lambda-test-shard|server-suite-shard} INDEX COUNT (0 <= INDEX < COUNT)\n' >&2
    return 2
  fi
}

check_compose_bindings() {
  bash server/tests/compose-bindings-test.sh
}

check_object_cache_mount() {
  bash server/tests/object-cache-mount-test.sh
}

# Roots are discovered, not listed: the list had to be extended by hand the day
# the access, bot and web roots landed, and the next root would be remembered
# or not.
check_terraform() {
  local root
  while IFS= read -r root; do
    check_terraform_root "${root}" || return 1
  done < <(find infra -mindepth 1 -maxdepth 1 -type d \
    -exec sh -c 'ls "$1"/*.tf >/dev/null 2>&1' _ {} \; -print | sort)
}

check_terraform_root() {
  local root="$1"
  if [[ "${root}" != infra/* || ! -d "${REPOSITORY_ROOT}/${root}" || ! -f "${REPOSITORY_ROOT}/${root}/versions.tf" ]]; then
    printf 'invalid Terraform root: %s\n' "${root}" >&2
    return 2
  fi
  printf -- '--- %s\n' "${root}"
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp/terraform-home \
    -v "${REPOSITORY_ROOT}:/workspace" -w "/workspace/${root}" \
    "${TERRAFORM_IMAGE}" fmt -check || return 1
  docker run --rm --user "$(id -u):$(id -g)" \
    -e HOME=/tmp/terraform-home -e TF_DATA_DIR=/tmp/terraform-data \
    -v "${REPOSITORY_ROOT}:/workspace" -w "/workspace/${root}" \
    --entrypoint sh "${TERRAFORM_IMAGE}" -c \
    'terraform init -backend=false -input=false >/dev/null && terraform test -var=aws_profile='
}

run_static() {
  step "markdown links" check_links
  step "shellcheck" check_shell
  step "workflow hygiene" check_workflows
  step "deployment change classifier" check_deployment_plan
}

run_app() {
  step "node tests (lambdas)" check_node
  step "production build (mini app)" check_web
  step "breakpoint gate (demo in headless Chrome)" check_ui
  step "MCP adapter tests and build" check_mcp
  step "lambda bundles" check_lambda_bundles
}

run_server() {
  step "server test suite (container)" check_server_suite
  step "compose bindings (host docker)" check_compose_bindings
  step "object cache mount (host docker)" check_object_cache_mount
}

run_terraform() {
  step "terraform fmt+test (all roots)" check_terraform
}

case "${mode}" in
  full)
    run_static
    run_app
    run_server
    run_terraform
    ;;
  fast)
    run_static
    run_app
    run_server
    ;;
  static) run_static ;;
  app) run_app ;;
  server) run_server ;;
  lambda-build)
    step "lambda typecheck" check_lambda_typecheck
    step "lambda bundles" check_lambda_bundles
    ;;
  lambda-test-shard)
    validate_shard "${@:2}" || exit 2
    step "lambda tests (shard ${2}/${3})" check_lambda_test_shard "$2" "$3"
    ;;
  web) step "production build and tests (mini app)" check_web ;;
  ui) step "breakpoint gate (demo in headless Chrome)" check_ui ;;
  mcp) step "MCP adapter tests and build" check_mcp ;;
  server-suite-shard)
    validate_shard "${@:2}" || exit 2
    step "server test suite (shard ${2}/${3})" check_server_suite "$2" "$3"
    ;;
  # The tests that need a Docker daemon, which the container shards do not have.
  server-host)
    step "compose bindings (host docker)" check_compose_bindings
    step "object cache mount (host docker)" check_object_cache_mount
    ;;
  terraform)
    step "lambda bundles" check_lambda_bundles
    run_terraform
    ;;
  terraform-root)
    if [[ $# -ne 2 ]]; then
      printf 'usage: scripts/check.sh terraform-root infra/terraform-root\n' >&2
      exit 2
    fi
    step "terraform fmt+test (${2})" check_terraform_root "$2"
    ;;
  *)
    printf 'usage: scripts/check.sh [full|fast|static|app|server|lambda-build|lambda-test-shard|web|ui|mcp|server-suite-shard|server-host|terraform]\n' >&2
    exit 2
    ;;
esac

if (( ${#failures[@]} > 0 )); then
  printf '\nfailed: %s\n' "${failures[*]}"
  exit 1
fi
printf '\nall checks passed\n'
