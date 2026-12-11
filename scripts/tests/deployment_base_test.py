from __future__ import annotations

import subprocess
import sys
import unittest
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPOSITORY / "scripts"))

from deployment_base import NOTHING_DEPLOYED, choose_base, last_deployed  # noqa: E402
from deployment_plan import changed_paths  # noqa: E402

# A linear main: a, then b, then c.
A, B, C, OTHER = "a" * 40, "b" * 40, "c" * 40, "d" * 40
HISTORY = [A, B, C]


def is_ancestor(ancestor: str, descendant: str) -> bool:
    if ancestor not in HISTORY or descendant not in HISTORY:
        return False
    return HISTORY.index(ancestor) <= HISTORY.index(descendant)


REFUSAL = "Refuse manual work that cannot be verified automatically"


def ok(revision: str) -> dict[str, object]:
    return {"title": f"Deploy production {revision}", "conclusion": "success", "jobs": []}


def failed(revision: str, jobs: list[dict[str, object]]) -> dict[str, object]:
    return {"title": f"Deploy production {revision}", "conclusion": "failure", "jobs": jobs}


def job(name: str, conclusion: str, *failed_steps: str) -> dict[str, object]:
    steps = [{"name": "Set up job", "conclusion": "success"}]
    steps += [{"name": step, "conclusion": "failure"} for step in failed_steps]
    return {"name": name, "conclusion": conclusion, "steps": steps}


def deployed_with(*manual_failures: str) -> list[dict[str, object]]:
    return [
        job("plan", "success"),
        job("manual-review", "failure", *manual_failures),
        job("infrastructure / deploy", "success"),
        job("identity", "skipped"),
    ]


def base(runs: list[dict[str, object]], head: str) -> str:
    return choose_base(runs, head, is_ancestor, main=C)[0]


class DeploymentBaseTest(unittest.TestCase):
    def test_a_deploy_carries_every_change_since_the_last_successful_deploy(self) -> None:
        # b was merged and its deploy never ran; c's deploy carries b as well.
        self.assertEqual(base([ok(A)], C), A)

    def test_the_newest_titled_run_is_the_deployed_revision(self) -> None:
        runs = [{"title": "Deploy production", "conclusion": "success"}, ok(B), ok(A)]
        self.assertEqual(last_deployed(runs), B)
        self.assertEqual(base(runs, C), B)

    def test_a_refusal_of_manual_work_alone_still_deployed_the_revision(self) -> None:
        # Reported once, on the run that brought the work in; the next deploy is measured from it.
        self.assertEqual(base([failed(B, deployed_with(REFUSAL)), ok(A)], C), B)

    def test_a_failed_deploy_job_is_not_deployed(self) -> None:
        jobs = [job("plan", "success"), job("manual-review", "failure", REFUSAL), job("infrastructure / deploy", "failure", "Apply")]
        self.assertEqual(base([failed(B, jobs), ok(A)], C), A)

    def test_a_manual_root_that_is_not_applied_keeps_failing(self) -> None:
        jobs = deployed_with("Verify manually managed Terraform roots are applied", REFUSAL)
        self.assertEqual(base([failed(B, jobs), ok(A)], C), A)

    def test_a_run_whose_plan_failed_deployed_nothing(self) -> None:
        jobs = [job("plan", "failure", "Classify the changes since that revision"), job("manual-review", "skipped")]
        self.assertEqual(base([failed(B, jobs), ok(A)], C), A)
        self.assertEqual(base([failed(B, []), ok(A)], C), A)

    def test_a_cancelled_run_is_not_deployed(self) -> None:
        cancelled = {"title": f"Deploy production {B}", "conclusion": "cancelled", "jobs": deployed_with(REFUSAL)}
        self.assertEqual(base([cancelled, ok(A)], C), A)

    def test_a_rerun_of_an_older_deploy_deploys_nothing(self) -> None:
        self.assertEqual(base([ok(C)], B), B)
        self.assertEqual(base([ok(C)], C), C)

    def test_without_a_titled_run_every_unit_is_deployed(self) -> None:
        # A new installation has no deploy to measure from.
        self.assertEqual(base([{"title": "Deploy production", "conclusion": "success"}], C), NOTHING_DEPLOYED)
        self.assertEqual(base([], C), NOTHING_DEPLOYED)

    def test_the_plan_reads_nothing_deployed_as_the_whole_tree(self) -> None:
        head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPOSITORY, check=True, text=True, capture_output=True).stdout.strip()
        tracked = subprocess.run(["git", "ls-tree", "-r", "--name-only", head], cwd=REPOSITORY, check=True, text=True, capture_output=True).stdout.splitlines()
        self.assertEqual(changed_paths(NOTHING_DEPLOYED, head), tracked)

    def test_a_deployed_revision_outside_the_history_is_refused(self) -> None:
        runs = [ok(OTHER)]
        with self.assertRaises(ValueError):
            base(runs, C)

    def test_a_commit_that_is_not_on_main_is_refused(self) -> None:
        runs = [ok(A)]
        with self.assertRaises(ValueError):
            base(runs, OTHER)

    def test_only_a_full_revision_is_accepted_as_head(self) -> None:
        runs = [ok(A)]
        with self.assertRaises(ValueError):
            base(runs, "main")

    def test_the_workflow_names_each_run_after_the_revision_it_deploys(self) -> None:
        workflow = (REPOSITORY / ".github/workflows/deploy-production.yml").read_text()
        self.assertIn("run-name: Deploy production ${{ github.event.workflow_run.head_sha }}", workflow)
        self.assertIn("status=completed", workflow)
        self.assertIn("scripts/deployment_base.py", workflow)
        # The step whose failure alone still counts as deployed is named in both places.
        self.assertIn(f"- name: {REFUSAL}", workflow)
        self.assertIn("  manual-review:", workflow)
        # Scripts run from main, never from the commit that triggered the run.
        plan_job = workflow.split("\n  plan:\n", 1)[1].split("\n  manual-review:", 1)[0]
        self.assertIn("ref: main", plan_job)
        self.assertNotIn("ref: ${{ github.event.workflow_run.head_sha }}", plan_job)


if __name__ == "__main__":
    unittest.main()
