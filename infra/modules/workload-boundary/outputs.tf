output "project_fence_json" {
  description = "What a Spawnpoint identity may never touch: another project's resources, buckets and records."
  value       = data.aws_iam_policy_document.project_fence.json
}

output "workload_boundary_json" {
  description = "The permissions boundary of every Spawnpoint workload role."
  value       = data.aws_iam_policy_document.workload_boundary.json
}
