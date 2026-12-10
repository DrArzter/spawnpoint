data "aws_caller_identity" "current" {}

data "aws_route53_zone" "api" {
  count        = local.custom_api_domain_enabled ? 1 : 0
  name         = var.dns_zone_name
  private_zone = false
}

data "aws_dynamodb_table" "access" {
  name = "spawnpoint-access"
}

data "aws_dynamodb_table" "lifecycle" {
  name = "spawnpoint-lifecycle-v2"
}

# Owned by infra/terraform-notifications, which applies before this root in a
# deploy (ADR-0113). A plan made before that apply finds no table yet: the
# inbox routes then answer 503 and no stream is wired, until the next apply.
data "aws_dynamodb_tables" "all" {}

data "aws_dynamodb_table" "notifications" {
  count = contains(data.aws_dynamodb_tables.all.names, "spawnpoint-notifications") ? 1 : 0
  name  = "spawnpoint-notifications"
}

locals {
  # Empty while the table does not exist yet.
  notifications_table_name = join("", data.aws_dynamodb_table.notifications[*].name)
}

data "aws_s3_bucket" "backups" {
  bucket = "spawnpoint-backups-${data.aws_caller_identity.current.account_id}"
}

data "aws_s3_bucket" "releases" {
  bucket = "spawnpoint-releases-${data.aws_caller_identity.current.account_id}"
}

locals {
  # Composed, not looked up: the storage root creates the bucket in the same deploy, after a plan that cannot see it yet.
  avatar_bucket_name        = "spawnpoint-avatars-${data.aws_caller_identity.current.account_id}"
  avatar_bucket_arn         = "arn:aws:s3:::${local.avatar_bucket_name}"
  custom_api_domain_enabled = var.api_domain_name != null && var.api_domain_name != ""
  # Behind the panel's distribution the API shares the panel's origin (ADR-0112), so it is addressed by it.
  public_api_url               = var.api_behind_panel ? trimsuffix(var.panel_url, "/") : (local.custom_api_domain_enabled ? "https://${var.api_domain_name}" : aws_apigatewayv2_api.access.api_endpoint)
  stop_state_machine_arn       = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-stop-server-v2"
  world_lifecycle_arn          = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-world-lifecycle"
  build_release_arn            = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-build-release"
  publish_preset_catalog_arn   = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-publish-preset-catalog"
  control_plane_view_table_arn = "arn:aws:dynamodb:${var.aws_region}:${data.aws_caller_identity.current.account_id}:table/${var.control_plane_view_table_name}"
  release_refs_table_arn       = "arn:aws:dynamodb:${var.aws_region}:${data.aws_caller_identity.current.account_id}:table/${var.release_refs_table_name}"
  operation_state_machines = [
    { type = "start", arn = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-start-server-v2" },
    { type = "stop", arn = local.stop_state_machine_arn },
    { type = "promote", arn = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-promote-release" },
    { type = "world", arn = local.world_lifecycle_arn },
    { type = "host", arn = "arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-delete-host" },
  ]
  # The log group the host's start commands write to; the same name as in infra/terraform/iam.tf and the workflows.
  session_command_log_group     = "/spawnpoint/session-commands"
  session_command_log_group_arn = "arn:aws:logs:${var.aws_region}:${data.aws_caller_identity.current.account_id}:log-group:${local.session_command_log_group}"
}

data "aws_iam_policy_document" "lambda_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "archive_file" "access_api" {
  type        = "zip"
  source_dir  = "${path.module}/../../lambdas/dist/access-api"
  output_path = "${path.module}/../../lambdas/dist/access-api.zip"
}

data "archive_file" "control_plane_subscriptions" {
  type        = "zip"
  source_dir  = "${path.module}/../../lambdas/dist/control-plane-subscriptions"
  output_path = "${path.module}/../../lambdas/dist/control-plane-subscriptions.zip"
}

data "archive_file" "world_lifecycle" {
  type        = "zip"
  source_dir  = "${path.module}/../../lambdas/dist/world-lifecycle"
  output_path = "${path.module}/../../lambdas/dist/world-lifecycle.zip"
}
