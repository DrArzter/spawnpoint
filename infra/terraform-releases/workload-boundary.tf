# Every role here carries the workload boundary (infra/terraform-github): the
# most it may do, whatever its own policy says.
locals {
  workload_boundary_arn = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/spawnpoint-workload-boundary"
}
