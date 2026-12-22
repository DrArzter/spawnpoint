#!/usr/bin/env bash
# Installs Spawnpoint into the AWS account this shell is signed in to
# (ADR-0112). Made for AWS CloudShell, where nothing else is needed:
#
#   git clone https://github.com/DrArzter/spawnpoint.git
#   ./spawnpoint/install.sh
#
# It needs no domain, no chat and no GitHub. It creates the state bucket and
# the secrets, applies every Terraform root, publishes the panel and prints
# the panel address with a one-time link that makes its holder the Owner.
# Each step checks what exists first: a second run finishes a stopped one, and
# `git pull` plus a second run updates the install. It never deletes anything.
#
# Usage: ./install.sh [--domain <name>] [--alert-email <address>] [--yes] [--dry-run]
#   --domain       serve the panel at a subdomain you delegate to Route 53
#   --alert-email  receives budget and cost alerts (asked when missing)
#   --yes          apply every plan without asking
#   --dry-run      check and report; change nothing
#
# AWS_PROFILE picks a profile on a laptop; unset, the shell's own credentials
# are used, as CloudShell provides them.

set -Eeuo pipefail

readonly REGION="eu-central-1"
readonly TERRAFORM_VERSION="1.15.8"
readonly NODE_VERSION="26.14.0"
readonly NODE_MINIMUM="22.12.0"
readonly UPSTREAM="https://github.com/DrArzter/spawnpoint.git"
readonly SIGNING_SECRET="/spawnpoint/auth/session-signing-secret"
repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
readonly repository_root

domain=""
alert_email="${SPAWNPOINT_ALERT_EMAIL:-}"
assume_yes=false
dry_run=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) domain="${2:-}"; shift 2 ;;
    --alert-email) alert_email="${2:-}"; shift 2 ;;
    --yes) assume_yes=true; shift ;;
    --dry-run) dry_run=true; shift ;;
    -h | --help)
      sed -n '2,21p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      printf 'error: unknown option %s\n' "$1" >&2
      exit 2
      ;;
  esac
done

export AWS_REGION="${REGION}"
export TF_VAR_aws_region="${REGION}"
export TF_IN_AUTOMATION=1
# Large and rebuilt on demand, so kept out of CloudShell's 1 GB home.
work_dir="${TMPDIR:-/tmp}/spawnpoint-install"
export TF_PLUGIN_CACHE_DIR="${work_dir}/terraform-plugins"
export npm_config_cache="${work_dir}/npm-cache"
if [[ -n "${AWS_PROFILE:-}" ]]; then
  export TF_VAR_aws_profile="${AWS_PROFILE}"
  ambient=false
else
  export TF_VAR_aws_profile=""
  ambient=true
fi

step() { printf '\n== %s\n' "$*"; }
note() { printf '   %s\n' "$*"; }
fail() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

confirm() {
  local question="$1" answer
  [[ "${assume_yes}" == true ]] && return 0
  read -r -p "   ${question} [y/N] " answer || return 1
  [[ "${answer}" == y || "${answer}" == Y ]]
}

version_at_least() {
  local version="$1" least="$2"
  python3 -I -c 'import sys; v = lambda s: tuple(int(p) for p in s.lstrip("v").split("-")[0].split("."));
sys.exit(0 if v(sys.argv[1]) >= v(sys.argv[2]) else 1)' "${version}" "${least}"
}

sha256_of() {
  local file="$1"
  if command -v sha256sum >/dev/null; then sha256sum "${file}" | cut -d' ' -f1; else shasum -a 256 "${file}" | cut -d' ' -f1; fi
}

# --- 1. Tools -------------------------------------------------------------------

platform() {
  local os arch
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "unsupported processor $(uname -m)" ;;
  esac
  printf '%s %s' "${os}" "${arch}"
}

# Downloads a release into the work directory once, checked against the
# checksum file published beside it.
fetch_checked() {
  local url="$1" sums_url="$2" name="$3" target="$4"
  curl -fsSL -o "${target}" "${url}" || fail "could not download ${url}"
  local expected
  expected="$(curl -fsSL "${sums_url}" | awk -v name="${name}" '$2 == name || $2 == "*"name {print $1}')"
  [[ -n "${expected}" && "$(sha256_of "${target}")" == "${expected}" ]] || {
    rm -f "${target}"
    fail "${name} does not match its published checksum"
  }
}

ensure_terraform() {
  if command -v terraform >/dev/null &&
    version_at_least "$(terraform version -json | jq -r .terraform_version)" "1.15.0"; then
    return
  fi
  local os arch bin="${work_dir}/bin"
  read -r os arch <<<"$(platform)"
  if [[ ! -x "${bin}/terraform" ]]; then
    note "downloading Terraform ${TERRAFORM_VERSION}"
    mkdir -p "${bin}"
    local name="terraform_${TERRAFORM_VERSION}_${os}_${arch}.zip"
    local base="https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}"
    fetch_checked "${base}/${name}" "${base}/terraform_${TERRAFORM_VERSION}_SHA256SUMS" "${name}" "${work_dir}/${name}"
    unzip -o -q "${work_dir}/${name}" terraform -d "${bin}"
    rm -f "${work_dir}/${name}"
  fi
  export PATH="${bin}:${PATH}"
}

ensure_node() {
  if command -v node >/dev/null && version_at_least "$(node --version)" "${NODE_MINIMUM}"; then
    return
  fi
  local os arch
  read -r os arch <<<"$(platform)"
  [[ "${arch}" == amd64 ]] && arch=x64
  local folder="node-v${NODE_VERSION}-${os}-${arch}"
  if [[ ! -x "${work_dir}/${folder}/bin/node" ]]; then
    note "downloading Node.js ${NODE_VERSION}"
    mkdir -p "${work_dir}"
    local base="https://nodejs.org/dist/v${NODE_VERSION}"
    fetch_checked "${base}/${folder}.tar.gz" "${base}/SHASUMS256.txt" "${folder}.tar.gz" "${work_dir}/${folder}.tar.gz"
    tar -xzf "${work_dir}/${folder}.tar.gz" -C "${work_dir}"
    rm -f "${work_dir}/${folder}.tar.gz"
  fi
  export PATH="${work_dir}/${folder}/bin:${PATH}"
}

preflight() {
  step "Checking the shell"
  local tool
  for tool in aws git curl jq openssl python3 zip unzip tar; do
    command -v "${tool}" >/dev/null || fail "${tool} is not installed; AWS CloudShell has every tool this needs"
  done
  mkdir -p "${work_dir}" "${TF_PLUGIN_CACHE_DIR}"
  ensure_terraform
  ensure_node
  note "Terraform $(terraform version -json | jq -r .terraform_version), Node.js $(node --version)"

  local caller
  caller="$(aws sts get-caller-identity --output json)" ||
    fail "this shell is not signed in to AWS; open AWS CloudShell from the console, or run aws login"
  account_id="$(jq -r .Account <<<"${caller}")"
  note "AWS account ${account_id} as $(jq -r .Arn <<<"${caller}"), region ${REGION}"
  state_bucket="spawnpoint-tfstate-${account_id}"

  # A launched host checks out this commit from the upstream repository.
  app_commit="$(git -C "${repository_root}" rev-parse HEAD)"
  git -C "${repository_root}" fetch -q "${UPSTREAM}" main ||
    fail "cannot reach ${UPSTREAM}"
  git -C "${repository_root}" merge-base --is-ancestor "${app_commit}" FETCH_HEAD ||
    fail "this clone has commits that are not on ${UPSTREAM}; hosts could not check them out"
  [[ "$(git -C "${repository_root}" rev-parse FETCH_HEAD)" == "${app_commit}" ]] ||
    note "a newer version is on ${UPSTREAM}; run git pull and this again to update"
  note "version ${app_commit:0:12}"
}

inputs() {
  step "Settings"
  while [[ -z "${alert_email}" ]]; do
    [[ "${dry_run}" == true ]] && { alert_email="dry-run@example.invalid"; break; }
    read -r -p "   Address for budget and cost alerts: " alert_email || fail "no alert address"
  done
  [[ "${alert_email}" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] ||
    fail "${alert_email} is not an email address"
  if [[ -n "${domain}" ]]; then
    domain="$(tr '[:upper:]' '[:lower:]' <<<"${domain%.}")"
    [[ "${domain}" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
      fail "${domain} is not a domain name"
    note "panel at https://${domain}/"
  else
    note "no domain: the panel gets an address from CloudFront"
  fi
}

# --- 2. State and secrets ---------------------------------------------------------

state() {
  step "Terraform state bucket"
  if aws s3api head-bucket --bucket "${state_bucket}" >/dev/null 2>&1; then
    note "${state_bucket} exists"
  elif [[ "${dry_run}" == true ]]; then
    note "would create ${state_bucket}"
    return
  else
    local root="${repository_root}/infra/terraform-bootstrap"
    terraform -chdir="${root}" init -input=false >/dev/null
    apply_plan "${root}" "the state bucket"
  fi
  local flags=(--force)
  [[ "${ambient}" == true ]] && flags+=(--ambient)
  "${repository_root}/scripts/write-backend-config.sh" "${flags[@]}" >/dev/null
}

# A SecureString written once. The value reaches the CLI through a 0600 file,
# never argv, and an existing parameter is never overwritten.
put_secret_once() {
  local name="$1" value="$2"
  if aws ssm get-parameter --name "${name}" --query Parameter.Name --output text >/dev/null 2>&1; then
    return
  fi
  if [[ "${dry_run}" == true ]]; then
    note "would write ${name}"
    return
  fi
  local file
  file="$(umask 077 && mktemp)"
  printf '%s' "${value}" >"${file}"
  aws ssm put-parameter --name "${name}" --type SecureString --value "file://${file}" --no-overwrite >/dev/null || {
    rm -f "${file}"
    fail "could not write ${name}"
  }
  rm -f "${file}"
  note "wrote ${name}"
}

random_secret() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48; }

secrets() {
  step "Secrets in Parameter Store"
  put_secret_once "${SIGNING_SECRET}" "$(random_secret)"
  put_secret_once /spawnpoint/host/env/RCON_PASSWORD "$(random_secret)"
  put_secret_once /spawnpoint/host/env/GRAFANA_ADMIN_PASSWORD "$(random_secret)"
  put_secret_once /spawnpoint/host/env/BACKUP_BUCKET "spawnpoint-backups-${account_id}"
  put_secret_once /spawnpoint/host/env/RELEASE_BUCKET "spawnpoint-releases-${account_id}"
  put_secret_once /spawnpoint/host/env/AWS_REGION "${REGION}"
  # Launch readiness needs these; CurseForge modpacks build once a real key replaces them.
  put_secret_once /spawnpoint/host/env/CF_API_KEY "not-configured"
  put_secret_once /spawnpoint/releases/curseforge-api-key "not-configured"
  note "secrets are in place; none is printed"
}

# --- 3. Build and apply ---------------------------------------------------------

build() {
  step "Building the Lambdas and the panel"
  [[ "${dry_run}" == true ]] && { note "would run npm ci and the builds"; return; }
  (cd "${repository_root}/lambdas" && npm ci --ignore-scripts --no-audit --no-fund >/dev/null && npm run build >/dev/null)
  (cd "${repository_root}/web" && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
  note "built"
}

apply_plan() {
  local root="$1" what="$2" plan_file="${work_dir}/plan.tfplan"
  terraform -chdir="${root}" plan -input=false -out="${plan_file}" >/dev/null
  local plan_json summary
  plan_json="$(terraform -chdir="${root}" show -json "${plan_file}")"
  summary="$(jq -r '[.resource_changes[]?.change.actions | select(. != ["no-op"]) | join("/")]
    | group_by(.) | map("\(length) \(.[0])") | join(", ")' <<<"${plan_json}")"
  if [[ -z "${summary}" ]]; then
    note "${what}: no changes"
    rm -f "${plan_file}"
    return
  fi
  note "${what}: ${summary}"
  if jq -e '[.resource_changes[]? | select(.change.actions | index("delete"))] | length > 0' <<<"${plan_json}" >/dev/null; then
    rm -f "${plan_file}"
    fail "${what}: the plan deletes or replaces something; the installer never does. Inspect it with terraform plan"
  fi
  if [[ "${dry_run}" == true ]]; then
    rm -f "${plan_file}"
    return
  fi
  confirm "Apply ${what}?" || fail "stopped before ${what}"
  terraform -chdir="${root}" apply -input=false "${plan_file}" >/dev/null
  rm -f "${plan_file}"
  note "${what}: applied"
}

apply_root() {
  local name="$1"
  local root="${repository_root}/infra/${name}"
  if [[ "${dry_run}" == true && ! -f "${root}/backend.hcl" ]]; then
    note "${name}: planned once the state bucket exists"
    return
  fi
  terraform -chdir="${root}" init -input=false -reconfigure -backend-config=backend.hcl >/dev/null
  apply_plan "${root}" "${name}"
}

output_of() {
  local name="$1" output="$2"
  terraform -chdir="${repository_root}/infra/${name}" output -raw "${output}" 2>/dev/null || true
}

delegation() {
  local servers
  servers="$(terraform -chdir="${repository_root}/infra/terraform-domain" output -json name_servers 2>/dev/null | jq -r '.[]' || true)"
  [[ -n "${servers}" ]] || return 0
  note "At the DNS provider of the parent domain, add NS records for ${domain}:"
  local server
  while IFS= read -r server; do note "  ${server}"; done <<<"${servers}"
  [[ "${dry_run}" == true ]] && return
  confirm "Do these records resolve now? The panel certificate waits for them." ||
    fail "add the NS records, then run this again"
}

infrastructure() {
  step "Infrastructure"
  export TF_VAR_alert_email="${alert_email}"
  export TF_VAR_repository_url="${UPSTREAM}"
  export TF_VAR_app_commit="${app_commit}"
  export TF_VAR_session_signing_secret_parameter="${SIGNING_SECRET}"
  # Email and password are the way in when there is no chat (ADR-0055, ADR-0112).
  export TF_VAR_password_login_enabled=true
  export TF_VAR_password_registration_enabled=true
  # A new account has no configured host: every world runs on a launched one.
  export TF_VAR_placement=fleet
  export TF_VAR_launch=enabled
  # No identity root here: the guardrails root creates the boundary every workload role names.
  export TF_VAR_create_workload_boundary=true
  if [[ -n "${domain}" ]]; then
    export TF_VAR_domain_name="${domain}"
    export TF_VAR_dns_zone_name="${domain}"
    export TF_VAR_api_domain_name="api.${domain}"
    export TF_VAR_game_dns_zone_name="${domain}"
    export TF_VAR_game_dns_suffix="${domain}"
  else
    export TF_VAR_domain_name=""
  fi

  apply_root terraform-guardrails
  apply_root terraform-storage
  if [[ -n "${domain}" ]]; then
    apply_root terraform-domain
    delegation
  fi
  apply_root terraform
  apply_root terraform-releases
  apply_root terraform-operations
  apply_root terraform-access
  apply_root terraform-notifications

  if [[ -n "${domain}" ]]; then
    export TF_VAR_panel_url="https://${domain}/"
    apply_root terraform-access-api
    apply_root terraform-web
  else
    # The panel's address exists once the distribution does, and the API's
    # address once the API does; each needs the other, so the panel goes twice.
    local api_host
    api_host="$(output_of terraform-access-api api_origin_host)"
    export TF_VAR_api_origin_host="${api_host}"
    apply_root terraform-web
    export TF_VAR_panel_url
    TF_VAR_panel_url="$(output_of terraform-web mini_app_url)"
    export TF_VAR_api_behind_panel=true
    apply_root terraform-access-api
    if [[ -z "${api_host}" ]]; then
      TF_VAR_api_origin_host="$(output_of terraform-access-api api_origin_host)"
      apply_root terraform-web
    fi
  fi
}

# --- 4. The panel and its Owner -----------------------------------------------

publish() {
  step "Panel"
  [[ "${dry_run}" == true ]] && { note "would build and upload the panel"; return; }
  AWS_PROFILE_NAME="${AWS_PROFILE:-}" "${repository_root}/scripts/deploy-web.sh" | sed 's/^/   /'
}

owner_link() {
  step "Owner"
  [[ "${dry_run}" == true ]] && { note "would print the one-time Owner link"; return; }
  local tool="${work_dir}/owner-invitation.mjs"
  "${repository_root}/lambdas/node_modules/.bin/esbuild" "${repository_root}/lambdas/tools/owner-invitation.ts" \
    --bundle --platform=node --format=esm --log-level=error --outfile="${tool}" \
    --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
  local result link reason
  result="$(node "${tool}" --table "$(output_of terraform-access access_table_name)" --panel-url "$(output_of terraform-web mini_app_url)")"
  link="$(sed -n 's/^owner_link=//p' <<<"${result}")"
  reason="$(sed -n 's/^reason=//p' <<<"${result}")"
  if [[ -z "${link}" ]]; then
    note "no link: ${reason:-unknown}. The deployment already has its Owner."
    return
  fi
  note "Make yourself the Owner, once, within seven days:"
  note "  1. Open the panel and create an account with your email and a password."
  note "  2. Open this link while signed in:"
  printf '\n   %s\n\n' "${link}"
  note "Anyone with the link can claim the panel until you do, so do not share it."
}

main() {
  [[ "${dry_run}" == true ]] && printf 'Dry run: nothing is changed.\n'
  preflight
  inputs
  state
  secrets
  build
  infrastructure
  publish
  owner_link
  step "Done"
  note "Panel: $(output_of terraform-web mini_app_url)"
  note "Confirm the email AWS sends to ${alert_email}, so cost alerts arrive."
  note "To update later: git pull, then run this again."
}

main
