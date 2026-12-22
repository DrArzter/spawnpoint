"""Every IAM policy an installed root names is created by an installed root, and the boundary has one definition."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[2]
INSTALL = REPOSITORY / "scripts/install.sh"
MODULE = REPOSITORY / "infra/modules/workload-boundary"
NAMED = re.compile(r":policy/(spawnpoint-[a-z0-9-]+)")
POLICY = re.compile(r'resource "aws_iam_policy" "[a-z0-9_]+" \{.*?\bname\s*=\s*"(spawnpoint-[a-z0-9-]+)"', re.S)


def installed_roots() -> list[Path]:
    script = INSTALL.read_text()
    names = ["terraform-bootstrap", *re.findall(r"^\s*apply_root (terraform[a-z-]*)\s*$", script, re.M)]
    return [REPOSITORY / "infra" / name for name in dict.fromkeys(names)]


def sources(root: Path) -> str:
    return "\n".join(path.read_text() for path in sorted(root.glob("*.tf")))


class WorkloadBoundaryTest(unittest.TestCase):
    def test_the_installer_applies_the_roots_this_test_reads(self) -> None:
        roots = installed_roots()
        self.assertIn(REPOSITORY / "infra/terraform-guardrails", roots)
        self.assertIn(REPOSITORY / "infra/terraform", roots)
        self.assertTrue(all(root.is_dir() for root in roots), roots)

    def test_every_policy_an_installed_root_names_is_created_by_an_installed_root(self) -> None:
        named: dict[str, list[str]] = {}
        created: set[str] = set()
        for root in installed_roots():
            text = sources(root)
            for name in NAMED.findall(text):
                named.setdefault(name, []).append(root.name)
            created.update(POLICY.findall(text))
        self.assertIn("spawnpoint-workload-boundary", named)
        missing = {name: roots for name, roots in named.items() if name not in created}
        self.assertEqual(missing, {}, "an installed root names a policy that no installed root creates")

    def test_the_boundary_has_one_definition(self) -> None:
        definition = re.compile(r'data "aws_iam_policy_document" "(workload_boundary|project_fence)"')
        owners = sorted(
            str(path.relative_to(REPOSITORY))
            for path in (REPOSITORY / "infra").rglob("*.tf")
            if ".terraform" not in path.parts and definition.search(path.read_text())
        )
        self.assertEqual(owners, ["infra/modules/workload-boundary/main.tf"])
        for root in ("terraform-github", "terraform-guardrails"):
            self.assertIn('source        = "../modules/workload-boundary"', sources(REPOSITORY / "infra" / root))


if __name__ == "__main__":
    unittest.main()
