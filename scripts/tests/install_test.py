from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[2]
ROOTS = (
    "terraform-bootstrap", "terraform-guardrails", "terraform-storage", "terraform-domain", "terraform",
    "terraform-releases", "terraform-operations", "terraform-access", "terraform-notifications", "terraform-access-api",
    "terraform-web",
)

# Every stub records one JSON line: its name, argv, and the Terraform inputs that
# decide the order of the roots.
RECORD = r"""record() {
  python3 -c 'import json,os,sys; print(json.dumps({"tool": sys.argv[1], "argv": sys.argv[2:],
    "panel_url": os.environ.get("TF_VAR_panel_url"), "api_origin_host": os.environ.get("TF_VAR_api_origin_host"),
    "api_behind_panel": os.environ.get("TF_VAR_api_behind_panel"), "profile": os.environ.get("TF_VAR_aws_profile"),
    "workload_boundary": os.environ.get("TF_VAR_create_workload_boundary")}))' "$@" >> "$CALLS"
}
"""

AWS = "#!/usr/bin/env bash\n" + RECORD + r"""record aws "$@"
case "$1 $2" in
  "sts get-caller-identity")
    if [[ "$*" == *"--query Account"* ]]; then echo 123456789012; else
    echo '{"Account":"123456789012","Arn":"arn:aws:iam::123456789012:root"}'; fi ;;
  "s3api head-bucket") [[ -f "$STATE/bucket" ]] ;;
  "ssm get-parameter") exit 1 ;;
  "ssm put-parameter")
    for argument in "$@"; do
      if [[ "$argument" == file://* ]]; then cat "${argument#file://}" >> "$STATE/secrets"; printf '\n' >> "$STATE/secrets"; fi
    done ;;
esac
"""

# A root's outputs exist once it is applied; the web root's actions come from $WEB_PLAN.
TERRAFORM = "#!/usr/bin/env bash\n" + RECORD + r"""record terraform "$@"
root=""
for argument in "$@"; do [[ "$argument" == -chdir=* ]] && root="$(basename "${argument#-chdir=}")"; done
for argument in "$@"; do
  case "$argument" in
    version) echo '{"terraform_version":"1.15.8"}'; exit 0 ;;
    apply) touch "$STATE/bucket" "$STATE/applied-$root"; exit 0 ;;
    show)
      actions='["create"]'; [[ "$root" == terraform-web && -n "${WEB_PLAN:-}" ]] && actions="$WEB_PLAN"
      echo "{\"resource_changes\":[{\"change\":{\"actions\":$actions}}]}"; exit 0 ;;
    output)
      [[ -f "$STATE/applied-$root" ]] || exit 1
      case "$*" in
        *api_origin_host*) echo "abc123.execute-api.eu-central-1.amazonaws.com" ;;
        *mini_app_url*) echo "https://d111.cloudfront.net/" ;;
        *access_table_name*) echo "spawnpoint-access" ;;
        *name_servers*) echo '["ns-1.example.net"]' ;;
      esac
      exit 0 ;;
  esac
done
"""

GIT = "#!/usr/bin/env bash\n" + RECORD + r"""record git "$@"
case "$*" in
  *"rev-parse HEAD"*) echo 1111111111111111111111111111111111111111 ;;
  *"rev-parse FETCH_HEAD"*) echo 1111111111111111111111111111111111111111 ;;
  *"merge-base"*) [[ -z "${GIT_AHEAD:-}" ]] ;;
esac
"""

NODE = "#!/usr/bin/env bash\n" + RECORD + r"""record node "$@"
if [[ "$1" == --version ]]; then echo v26.14.0; exit 0; fi
echo "owner_link=https://d111.cloudfront.net/#/join?token=$(printf 'a%.0s' {1..43})"
echo "reason="
"""

PLAIN = "#!/usr/bin/env bash\n" + RECORD + 'record "$(basename "$0")" "$@"\n'


class InstallTest(unittest.TestCase):
    def setUp(self) -> None:
        self.work = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.work)
        repo = self.work / "repo"
        for script in ("install.sh", "write-backend-config.sh"):
            target = repo / "scripts" / script
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPOSITORY / "scripts" / script, target)
        self.executable(repo / "scripts/deploy-web.sh", PLAIN)
        self.executable(repo / "lambdas/node_modules/.bin/esbuild", PLAIN)
        (repo / "web").mkdir()
        for root in ROOTS:
            (repo / "infra" / root).mkdir(parents=True)
            if root != "terraform-bootstrap":
                (repo / "infra" / root / "backend.hcl.example").write_text(f'key = "spawnpoint/{root}.tfstate"\n')
        self.bin = self.work / "bin"
        for name, body in (("aws", AWS), ("terraform", TERRAFORM), ("git", GIT), ("node", NODE), ("npm", PLAIN)):
            self.executable(self.bin / name, body)
        self.state = self.work / "state"
        self.state.mkdir()
        self.calls = self.work / "calls.jsonl"

    @staticmethod
    def executable(path: Path, body: str) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)
        path.chmod(path.stat().st_mode | stat.S_IXUSR)

    def install(self, *arguments: str, **environment: str) -> subprocess.CompletedProcess[str]:
        env = {
            **os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "CALLS": str(self.calls), "STATE": str(self.state),
            "TMPDIR": str(self.work / "tmp"), "SPAWNPOINT_ALERT_EMAIL": "alerts@example.com", **environment,
        }
        env.pop("AWS_PROFILE", None)
        return subprocess.run(
            [os.environ.get("INSTALL_BASH", "bash"), str(self.work / "repo/scripts/install.sh"), *arguments],
            env=env, input="", text=True, capture_output=True, check=False,
        )

    def recorded(self, tool: str) -> list[dict]:
        if not self.calls.exists():
            return []
        return [call for call in map(json.loads, self.calls.read_text().splitlines()) if call["tool"] == tool]

    def applies(self) -> list[dict]:
        result = []
        for call in self.recorded("terraform"):
            if "apply" in call["argv"]:
                root = next(argument for argument in call["argv"] if argument.startswith("-chdir="))
                result.append({**call, "root": Path(root.removeprefix("-chdir=")).name})
        return result

    def test_an_install_without_a_domain_shares_one_address_and_prints_the_owner_link(self) -> None:
        result = self.install("--yes")
        self.assertEqual(result.returncode, 0, result.stderr)
        roots = [call["root"] for call in self.applies()]
        self.assertEqual(roots, [
            "terraform-bootstrap", "terraform-guardrails", "terraform-storage", "terraform", "terraform-releases",
            "terraform-operations", "terraform-access", "terraform-notifications", "terraform-web", "terraform-access-api",
            "terraform-web",
        ])
        first_web, api, second_web = self.applies()[-3:]
        self.assertEqual(first_web["api_origin_host"], "")
        self.assertEqual(api["panel_url"], "https://d111.cloudfront.net/")
        self.assertEqual(api["api_behind_panel"], "true")
        self.assertEqual(second_web["api_origin_host"], "abc123.execute-api.eu-central-1.amazonaws.com")
        self.assertIn("https://d111.cloudfront.net/#/join?token=", result.stdout)
        self.assertNotIn("terraform-domain", roots)

    def test_the_guardrails_create_the_workload_boundary_before_any_workload_role(self) -> None:
        result = self.install("--yes")
        self.assertEqual(result.returncode, 0, result.stderr)
        applies = self.applies()
        roots = [call["root"] for call in applies]
        self.assertLess(roots.index("terraform-guardrails"), roots.index("terraform"))
        guardrails = next(call for call in applies if call["root"] == "terraform-guardrails")
        self.assertEqual(guardrails["workload_boundary"], "true")

    def test_credentials_come_from_the_shell_with_no_profile(self) -> None:
        result = self.install("--yes")
        self.assertEqual(result.returncode, 0, result.stderr)
        backend = (self.work / "repo/infra/terraform-web/backend.hcl").read_text()
        self.assertIn('bucket       = "spawnpoint-tfstate-123456789012"', backend)
        self.assertNotIn("profile", backend)
        self.assertTrue(all(call["profile"] == "" for call in self.applies()))
        self.assertFalse(any("--profile" in call["argv"] for call in self.recorded("aws")))

    def test_secrets_reach_aws_only_through_files(self) -> None:
        result = self.install("--yes")
        self.assertEqual(result.returncode, 0, result.stderr)
        secrets = [line for line in (self.state / "secrets").read_text().splitlines() if len(line) >= 32]
        self.assertGreaterEqual(len(secrets), 3)
        for call in self.calls.read_text().splitlines():
            for secret in secrets:
                self.assertNotIn(secret, call, "a secret reached a command line")
        puts = [call["argv"] for call in self.recorded("aws") if call["argv"][:2] == ["ssm", "put-parameter"]]
        self.assertTrue(all("--no-overwrite" in argv and "SecureString" in argv for argv in puts))

    def test_a_second_run_applies_the_panel_once(self) -> None:
        self.assertEqual(self.install("--yes").returncode, 0)
        self.calls.unlink()
        self.assertEqual(self.install("--yes").returncode, 0)
        roots = [call["root"] for call in self.applies()]
        self.assertEqual(roots.count("terraform-web"), 1)
        self.assertEqual(self.applies()[roots.index("terraform-web")]["api_origin_host"], "abc123.execute-api.eu-central-1.amazonaws.com")

    def test_a_domain_delegates_the_zone_and_keeps_one_panel_apply(self) -> None:
        result = self.install("--yes", "--domain", "Play.Example.com.")
        self.assertEqual(result.returncode, 0, result.stderr)
        roots = [call["root"] for call in self.applies()]
        self.assertIn("terraform-domain", roots)
        self.assertEqual(roots.count("terraform-web"), 1)
        self.assertEqual(self.applies()[roots.index("terraform-access-api")]["panel_url"], "https://play.example.com/")
        self.assertIn("ns-1.example.net", result.stdout)

    def test_a_plan_that_deletes_stops_the_install(self) -> None:
        result = self.install("--yes", WEB_PLAN='["delete","create"]')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("deletes or replaces", result.stderr)
        self.assertNotIn("terraform-access-api", [call["root"] for call in self.applies()])

    def test_a_clone_with_commits_hosts_cannot_fetch_is_refused(self) -> None:
        result = self.install("--yes", GIT_AHEAD="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not on https://github.com/DrArzter/spawnpoint.git", result.stderr)
        self.assertEqual(self.applies(), [])

    def test_a_dry_run_changes_nothing(self) -> None:
        result = self.install("--dry-run")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.applies(), [])
        self.assertFalse(any(call["argv"][:2] == ["ssm", "put-parameter"] for call in self.recorded("aws")))
        self.assertEqual(self.recorded("npm"), [])


if __name__ == "__main__":
    unittest.main()
