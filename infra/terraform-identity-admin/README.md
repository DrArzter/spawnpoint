# infra/terraform-identity-admin: the identity anchor

This root owns two IAM roles. They exist so that the pipeline can apply
[`../terraform-github`](../terraform-github/README.md), the root that defines its own deploy and plan identities,
without being able to widen its own permissions
([ADR-0044](../../docs/adr/0044-apply-github-identities-behind-an-owner-gate.md),
[ADR-0117](../../docs/adr/0117-the-identity-admin-is-applied-behind-its-own-gate.md)).

| Role | Trusted by | May do |
| --- | --- | --- |
| `spawnpoint-github-identity-admin` | The owner-reviewed `production-identity` environment | Create and update the GitHub identities and the OIDC provider. It never deletes one and cannot touch itself. It may delete an old version of its managed policies, because IAM keeps only five |
| `anchor/spawnpoint-identity-anchor` | The owner-reviewed `production-identity-admin` environment | Change the identity-admin role and this root's state. It never deletes and cannot touch itself |

- The `identity` and `identity-admin` jobs of `Deploy production` use these roles, only after the owner approves the
  gate and only for a commit that `Check` passed on `main`.
- The deploy role is denied both roles by name. The anchor's `/anchor/` path also keeps it outside the deploy role's
  `role/spawnpoint-*` scope.
- **The anchor role is applied by hand.** `hand-apply-only.txt` names its addresses, and
  `scripts/terraform-apply-safe.sh` refuses a plan that changes one. It changes only when the repository identity or
  the environment name changes.

`scripts/onboard.sh` does the first apply and creates both environments
([docs/onboarding.md](../../docs/onboarding.md#with-a-github-pipeline)).
