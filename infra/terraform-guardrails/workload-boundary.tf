# Every workload role names the boundary policy spawnpoint-workload-boundary. In
# production the identity root (terraform-github) owns it; an install has no
# identity root, so the installer turns this on (ADR-0112). Never on in both.
module "workload_boundary" {
  source        = "../modules/workload-boundary"
  dns_zone_name = var.dns_zone_name
}

resource "aws_iam_policy" "workload_boundary" {
  count = var.create_workload_boundary ? 1 : 0

  name        = "spawnpoint-workload-boundary"
  description = "The permissions boundary of every Spawnpoint workload role."
  policy      = module.workload_boundary.workload_boundary_json
}
