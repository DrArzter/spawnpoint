# infra/terraform: the host side

This root owns what a game host needs and nothing that holds data: the VPC, subnet and security groups, the host IAM
role, the launch template for launched hosts (`spawnpoint-fleet-host`), the SSM documents, the two host workflows
(`spawnpoint-start-server`, `spawnpoint-stop-server`), the `spawnpoint-lifecycle-v2` table and its coordinator Lambda,
and their alarms.

It does not own:

- **The persistent host.** `compute.tf` holds only `removed` blocks, so Terraform forgot the instance and its data
  volume without deleting them. The panel deletes that host
  ([ADR-0100](../../docs/adr/0100-delete-a-persistent-host-from-the-panel.md)).
- **Launched hosts.** The start workflow creates them from the launch template and the drain terminates them
  ([ADR-0054](../../docs/adr/0054-place-a-session-on-a-host-with-room.md)).
- **Data.** Buckets are in [`../terraform-storage`](../terraform-storage/README.md). Releases and worlds are never
  Terraform's business ([ADR-0011](../../docs/adr/0011-terraform-for-infrastructure.md)).

Rules:

- Both security groups open each game module's port to the internet, and the persistent host's group also opens the
  slot port range ([ADR-0085](../../docs/adr/0085-a-persistent-host-serves-public-worlds-too.md)). SSH is never open;
  hosts are reached through SSM.
- A secret is never a variable or an output. Secrets live in SSM Parameter Store and are named, not passed.
- `backend.hcl` is ignored by Git and holds no credentials. Write it with `scripts/write-backend-config.sh`.
- The lifecycle table has no TTL on purpose: a lease expires by a conditional write, and TTL must never delete the
  current record.
- The two host workflows are the host step of the V2 workflows in
  [`../terraform-operations`](../terraform-operations/README.md), which run them as child executions
  ([workflows/README.md](../../workflows/README.md)).

The order in which the roots apply is in [docs/README.md](../../docs/README.md#infrastructure). Production is applied
by the pipeline, not by hand ([docs/runbook.md](../../docs/runbook.md#apply-by-pipeline)).
