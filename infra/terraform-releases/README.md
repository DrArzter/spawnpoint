# infra/terraform-releases: the release builder

This root owns what builds a release: the CodeBuild project, its source bundle in S3, its roles and log group, and the
`spawnpoint-build-release` and `spawnpoint-publish-preset-catalog` workflows. A build publishes a release and never
changes a world's desired release, starts a host or touches a world.

It needs only the release bucket from [`../terraform-storage`](../terraform-storage/README.md) and the CurseForge
key. CodeBuild is billed only while a build runs.

## Before the first apply

- Run `npm --prefix ../../lambdas run build`. The source bundle carries `lambdas/dist/release-writer/index.cjs`, so
  the file must exist at plan time.
- Create the CurseForge key once, without putting it in shell history. CodeBuild reads it from Parameter Store;
  GitHub and Terraform never receive it.

  ```bash
  read -rsp 'CurseForge API key: ' CF_KEY && printf '\n'
  printf '%s' "$CF_KEY" | aws ssm put-parameter \
    --name /spawnpoint/releases/curseforge-api-key \
    --type SecureString --value file:///dev/stdin
  unset CF_KEY
  ```

## Storage layout

`release_storage_layout` selects what the builder writes: `legacy` (per-release keys) or `objects-v1` (files named by
SHA-256 under `objects/`, and a manifest that names them by digest;
[ADR-0080](../../docs/adr/0080-store-release-files-by-content.md)). The default in code is `legacy`. CI sets it from
the repository variable `SPAWNPOINT_RELEASE_STORAGE_LAYOUT`. The procedure is in
[docs/release-storage-runbook.md](../../docs/release-storage-runbook.md).

The builder's role may read and write items in the reference table and has no `s3:Delete*`.

## Upstream cache

The builder keeps the upstream files it verified under `upstream/` in the release bucket
(`server/scripts/_upstream-cache.sh`). A file enters the cache only after its checksum and size check passes, and a
hit is checked again. A miss, a mismatch or an S3 error falls back to the upstream download. The role may get and put
under `upstream/` only; it cannot list or delete, and the storage root's lifecycle rule expires the prefix.
