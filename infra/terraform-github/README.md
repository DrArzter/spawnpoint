# infra/terraform-github: the pipeline's identities

GitHub Actions reaches AWS through OIDC roles. There are no AWS access keys to store or rotate
([ADR-0043](../../docs/adr/0043-deploy-production-from-reviewed-pull-requests.md),
[ADR-0044](../../docs/adr/0044-apply-github-identities-behind-an-owner-gate.md)). This root owns three roles that
are kept apart on purpose.

| Role | Trusted by | May do |
| --- | --- | --- |
| Release | The `main` branch of each config repository in `github_subjects` | Start the `spawnpoint-build-release` and `spawnpoint-publish-preset-catalog` workflows, read their executions, and write under `config-sources/*` in the release bucket. It cannot run CodeBuild, read the CurseForge key, start a host or promote a release. With no config repository the role does not exist |
| Deploy | This repository's `production` environment | Read, create and update what the Terraform roots declare. It may delete only state locks, old web assets and the control-plane wiring a root allow-lists. It cannot change itself or any `spawnpoint-github-*` identity |
| Plan | This repository's owner-reviewed `production-plan` environment | Read Terraform state and infrastructure metadata. It cannot write a lock, change AWS or apply |

Rules:

- **Spawnpoint identities reach only Spawnpoint.** The deploy role and every workload
  role (through `spawnpoint-workload-boundary`) carry explicit Denies that no Allow lifts. They never touch a
  resource whose `Project` tag is anything but `spawnpoint`, nor create one with another tag; they write only to buckets
  named `spawnpoint-*`; they change DNS records only under the zone named by `dns_zone_name` (the
  `SPAWNPOINT_DOMAIN` repository variable), and a change that touches any other name is refused whole. Every
  Spawnpoint root tags `Project = spawnpoint` and names `spawnpoint-*`, so the fence never stands in its own way.
  The fence and the boundary are defined once, in [`modules/workload-boundary`](../modules/workload-boundary/); an
  install without this root creates the boundary from the guardrails root instead.

- **A plan with a delete or a replacement is refused** unless the root's `destroy-allowed.txt` names the exact address
  ([scripts/README.md](../../scripts/README.md#allowing-a-destroy)). The deploy role can never delete a host, a
  volume, a bucket, a table, a hosted zone or the OIDC provider.
- **The pipeline cannot widen its own permissions.** This root is applied only by the `identity` job of
  `Deploy production`, with the role from [`../terraform-identity-admin`](../terraform-identity-admin/README.md),
  after the owner approves the `production-identity` environment.
- **The repository subject is not committed.** CI reads it from its own token; a local apply passes
  `TF_VAR_github_repository_subject`. The config repositories come from the `CONFIG_REPOSITORY_SUBJECTS` repository
  variable, a JSON list such as `["repo:owner/minecraft-config:ref:refs/heads/main"]`.
- **Shared values are repository variables, not defaults in a root:** `AWS_REGION`, `TF_STATE_BUCKET`,
  `SPAWNPOINT_DOMAIN`, `SPAWNPOINT_MINI_APP_URL`, `SPAWNPOINT_LEGACY_PANEL_URL`, `TELEGRAM_OIDC_CLIENT_ID` and the
  optional `GOOGLE_OIDC_CLIENT_ID`.

## First apply

`scripts/onboard.sh` applies this root once from the owner's machine, creates the GitHub environments and sets the
role ARNs ([docs/onboarding.md](../../docs/onboarding.md#with-a-github-pipeline)). After that every change is planned
in its pull request and applied by the `identity` job.

A config repository needs four variables from this root's outputs: `AWS_RELEASE_ROLE_ARN`
(`github_release_role_arn`), `AWS_BUILD_RELEASE_STATE_MACHINE_ARN` (`build_release_state_machine_arn`),
`AWS_PRESET_CATALOG_STATE_MACHINE_ARN` (`publish_preset_catalog_state_machine_arn`) and `AWS_RELEASE_BUCKET`
(`release_bucket_name`). Its workflow uploads a snapshot of the chosen commit to the release bucket, so CodeBuild needs
no GitHub credential.
