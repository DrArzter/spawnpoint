# ADR-0117 — The identity-admin role is applied behind its own owner gate

- Status: Accepted
- Date: 2026-12-10
- Milestone: M6
- Amends: [ADR-0044](0044-apply-github-identities-behind-an-owner-gate.md) (which kept the whole anchor root a hand
  apply)

## Context

ADR-0044 made `infra/terraform-identity-admin` the one root that only a hand applies. That root now changes with the
pipeline's own work: the workload permissions boundary gave the identity-admin role new rights, and every such change
waited on a workstation with a fresh `aws login`.

## Decision

**The root gets a second, smaller anchor, and only that anchor stays a hand apply.**

- The root also owns `anchor/spawnpoint-identity-anchor`. It trusts one OIDC subject: this repository's
  `production-identity-admin` environment, which only the owner approves.
- The anchor may create and update the identity-admin role and write this root's state. It may delete nothing and may
  not change itself.
- Its `/anchor/` path keeps its ARN outside `role/spawnpoint-*` (the deploy role) and `role/spawnpoint-github-*` (the
  identity job). Both deny `role/anchor/*` by name as well.
- `Deploy production` runs a new `identity-admin` job before the `identity` job when the root changes. The plan no
  longer reports the root as manual work.
- `hand-apply-only.txt` names the anchor's own addresses. `scripts/terraform-apply-safe.sh` refuses a plan that changes
  one, so a change to the anchor still needs a hand apply.

## Consequences

- A change to the identity-admin role needs a reviewed merge to `main` and an owner approval, no workstation.
- The anchor needs one hand apply to exist, and a hand apply each time it changes, which should be never.
- Every step that can widen an identity still passes the owner's approval of a commit `Check` passed on `main`.
- Amended 2026-12-10: the identity job may delete an old version of the managed policies it owns
  (`spawnpoint-workload-boundary`, `spawnpoint-github-deploy-*`). IAM keeps five versions, Terraform removes the oldest
  before it writes a sixth, and the version in use cannot be deleted, so a deletion removes history, never a right.
  CloudTrail keeps the record of every version.
