# The identity anchor

This root owns one IAM role, `spawnpoint-github-identity-admin`, and nothing else. It exists so that
[`../terraform-github`](../terraform-github/) — the root that defines the pipeline's deploy and plan identities — can be
applied by the pipeline without the pipeline being able to widen its own permissions.

The deployment identity is denied from editing itself and from touching this role; this role may change the GitHub
identities and the OIDC provider — create and update, never delete — and is denied from touching itself. The one
exception: it may delete an old version of its managed policies, because IAM keeps only five and the version in use
cannot be deleted. Its trust is
pinned to one OIDC subject: this repository's owner-reviewed `production-identity` environment, so a run of the
`identity` job in `Deploy production` receives it only after the owner approves the gate, and only for a commit that
`Check` has already passed on `main`.

This root also owns the anchor role, `anchor/spawnpoint-identity-anchor`. A change to the identity-admin role is applied
by the `identity-admin` job in `Deploy production`: it runs from the owner-reviewed `production-identity-admin`
environment, only after the owner approves the gate, and only for a commit that `Check` has already passed on `main`.
The anchor role may change the identity-admin role and this root's state, never delete, and never itself. Its `/anchor/`
path keeps its ARN outside the deploy role's `role/spawnpoint-*` and the identity job's `role/spawnpoint-github-*`, and
both deny it by name.

**The anchor role itself is applied by hand.** `hand-apply-only.txt` names its addresses, and
`scripts/terraform-apply-safe.sh` refuses a plan that changes one. Something has to be the anchor, and the anchor has to
sit outside the automation's reach. It changes only when the repository identity or the environment name changes, which
should be never.

## Order

`bootstrap` → `guardrails` → `storage` → `releases` → **`identity-admin`** → `github`.

## Plan and apply

Write the ignored `backend.hcl` of every root with `scripts/write-backend-config.sh`, then:

```bash
export TF_VAR_github_repository_subject=repo:<owner>/<name>
terraform init -backend-config=backend.hcl
terraform plan -out=identity-admin.tfplan
terraform show identity-admin.tfplan
terraform apply identity-admin.tfplan
```

The first apply creates the two roles and their inline policies. Then, once:

```bash
gh api --method PUT repos/<owner>/<name>/environments/production-identity \
  --input - <<'JSON'
{"reviewers":[{"type":"User","id":<repository-owner-user-id>}],"prevent_self_review":false}
JSON
gh variable set AWS_IDENTITY_ROLE_ARN \
  --repo <owner>/<name> \
  --env production-identity \
  --body "$(terraform output -raw github_identity_admin_role_arn)"
gh api --method PUT repos/<owner>/<name>/environments/production-identity-admin \
  --input - <<'JSON'
{"reviewers":[{"type":"User","id":<repository-owner-user-id>}],"prevent_self_review":false,"deployment_branch_policy":{"protected_branches":true,"custom_branch_policies":false}}
JSON
gh variable set AWS_IDENTITY_ANCHOR_ROLE_ARN \
  --repo <owner>/<name> \
  --env production-identity-admin \
  --body "$(terraform output -raw identity_anchor_role_arn)"
```

## Local verification

```bash
terraform fmt -check -diff
terraform init -backend=false
terraform validate
terraform test
```

The mock tests use no AWS credentials and create no resources. They pin the trust subject, refuse any `iam:Delete*`
grant, scope every IAM permission to the `spawnpoint-github-*` roles or the provider, and assert the self-deny.
