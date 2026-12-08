#!/usr/bin/env python3
"""Choose the revision a production deploy is measured from: the last one deployed.

Measured from the push before it, a deploy lost every change whose own deploy
never ran: a Check cancelled by the next merge, a queued deploy replaced by a
newer one, a deploy that failed. Measured from the last successful deploy, the
next deploy carries all of them.

A run whose only failure is the refusal of manual work that no job can verify
(a host user-data change, the bootstrap root) still deployed its revision: that
refusal reports the work once, on the run that brought it in, and does not
repeat it on every later deploy.

Usage: deployment_base.py <head-sha> < runs.json
The runs are completed `Deploy production` runs on main, newest first, as a JSON
list of {"title", "conclusion", "jobs"}; "jobs" holds each job's name, conclusion
and steps for a failed run. Prints the base revision; the reason goes to
standard error.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from collections.abc import Callable, Iterable, Mapping
from typing import Any

from deployment_plan import validated_revision

# deploy-production.yml names each run after the revision it deploys.
TITLE = re.compile(r"Deploy production ([0-9a-f]{40})")

# deployment_plan.py reads this base as "nothing is deployed": every unit.
NOTHING_DEPLOYED = "0" * 40


# The one step whose failure does not undo a deploy: it reports work for a person.
MANUAL_JOB = "manual-review"
MANUAL_REFUSAL = "Refuse manual work that cannot be verified automatically"
PASSED = {"success", "skipped"}


def manual_refusal_only(jobs: Iterable[Mapping[str, Any]]) -> bool:
    jobs = list(jobs)
    if not any(job.get("name") == "plan" and job.get("conclusion") == "success" for job in jobs):
        return False
    for job in jobs:
        if job.get("conclusion") in PASSED:
            continue
        if job.get("name") != MANUAL_JOB:
            return False
        # A manual root that is not applied keeps failing until it is: only the refusal is reported once.
        failed = [step.get("name") for step in job.get("steps", []) if step.get("conclusion") not in PASSED]
        if failed != [MANUAL_REFUSAL]:
            return False
    return True


def deployed(run: Mapping[str, Any]) -> bool:
    if run.get("conclusion") == "success":
        return True
    return run.get("conclusion") == "failure" and manual_refusal_only(run.get("jobs") or [])


def last_deployed(runs: Iterable[Mapping[str, Any]]) -> str | None:
    for run in runs:
        match = TITLE.fullmatch(str(run.get("title", "")).strip())
        if match is not None and deployed(run):
            return match.group(1)
    return None


def choose_base(
    runs: Iterable[Mapping[str, Any]],
    head: str,
    is_ancestor: Callable[[str, str], bool],
    main: str = "HEAD",
) -> tuple[str, str]:
    head = validated_revision(head)
    # The checkout is main: a commit outside it, such as a fork's, is never deployed.
    if not is_ancestor(head, main):
        raise ValueError(f"{head} is not on main")
    revision = last_deployed(runs)
    if revision is None:
        # A new installation: no deploy has succeeded, so no unit can be skipped.
        return NOTHING_DEPLOYED, "no deploy has succeeded yet; deploying every unit"
    if revision == head or is_ancestor(head, revision):
        # A rerun of an older deploy must not put older code back.
        return head, f"{revision} is deployed and already contains {head}; nothing to deploy"
    if is_ancestor(revision, head):
        return revision, f"measuring from the last deployed revision {revision}"
    raise ValueError(f"the last deployed revision {revision} is not in the history of {head}")


def git_is_ancestor(ancestor: str, descendant: str) -> bool:
    return subprocess.run(["git", "merge-base", "--is-ancestor", ancestor, descendant], check=False).returncode == 0


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: deployment_base.py <head-sha> < runs.json", file=sys.stderr)
        return 2
    try:
        runs = json.load(sys.stdin)
        if not isinstance(runs, list):
            raise ValueError("the runs must be a JSON list")
        base, reason = choose_base(runs, sys.argv[1], git_is_ancestor)
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(reason, file=sys.stderr)
    print(base)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
