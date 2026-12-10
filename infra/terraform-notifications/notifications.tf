# Notifications (ADR-0113): one table of events and inboxes, and the router
# that fills it from every source. Every install applies this root, also one
# without a chat.

data "aws_caller_identity" "current" {}

locals {
  account_id      = data.aws_caller_identity.current.account_id
  router_name     = "spawnpoint-notification-router"
  router_log_name = "/aws/lambda/${local.router_name}"
  # The executions whose status changes are notifications; the router keeps
  # the silent ones silent. A machine not yet deployed matches nothing.
  notified_machines = [for name in [
    "spawnpoint-start-server-v2",
    "spawnpoint-stop-server-v2",
    "spawnpoint-idle-watchdog-v2",
    "spawnpoint-promote-release",
    "spawnpoint-drain-host-v2",
  ] : "arn:aws:states:${var.aws_region}:${local.account_id}:stateMachine:${name}"]
}

data "aws_dynamodb_table" "access" {
  name = "spawnpoint-access"
}

data "aws_sns_topic" "alerts" {
  name = "spawnpoint-alert"
}

# Events and inbox entries live 30 days; the stream lets the panel reload
# when an event lands (ADR-0104).
resource "aws_dynamodb_table" "notifications" {
  name         = "spawnpoint-notifications"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  stream_enabled   = true
  stream_view_type = "NEW_IMAGE"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  server_side_encryption {
    enabled = true
  }

  tags = {
    Name    = "spawnpoint-notifications"
    Purpose = "notification-inbox"
  }
}

data "archive_file" "router_bundle" {
  type        = "zip"
  source_dir  = "${path.module}/../../lambdas/dist/notification-router"
  output_path = "${path.module}/../../lambdas/dist/notification-router.zip"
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

resource "aws_iam_role" "router" {
  permissions_boundary = local.workload_boundary_arn

  name               = local.router_name
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

data "aws_iam_policy_document" "router" {
  statement {
    sid       = "WriteLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.router.arn}:*"]
  }

  # Who holds a permission: the active identities and the roles, from the index.
  statement {
    sid       = "ReadTheAudience"
    actions   = ["dynamodb:Query"]
    resources = ["${data.aws_dynamodb_table.access.arn}/index/gsi1"]
  }

  statement {
    sid       = "WriteEventsAndInboxes"
    actions   = ["dynamodb:PutItem"]
    resources = [aws_dynamodb_table.notifications.arn]
  }
}

resource "aws_iam_role_policy" "router" {
  name   = local.router_name
  role   = aws_iam_role.router.id
  policy = data.aws_iam_policy_document.router.json
}

# Before the function, so Lambda never creates the group without retention.
resource "aws_cloudwatch_log_group" "router" {
  name              = local.router_log_name
  retention_in_days = 14
}

resource "aws_lambda_function" "router" {
  function_name    = local.router_name
  role             = aws_iam_role.router.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.router_bundle.output_path
  source_code_hash = data.archive_file.router_bundle.output_base64sha256
  timeout          = 30
  memory_size      = 256

  environment {
    variables = {
      ACCESS_TABLE_NAME   = data.aws_dynamodb_table.access.name
      NOTIFICATIONS_TABLE = aws_dynamodb_table.notifications.name
    }
  }

  depends_on = [aws_cloudwatch_log_group.router, aws_iam_role_policy.router]
}

# The ways in: executions, access events, direct notifications and the alert topic.
resource "aws_cloudwatch_event_rule" "notifications" {
  for_each = {
    executions = {
      description = "Spawnpoint workflow status changes as notifications."
      pattern = {
        source        = ["aws.states"]
        "detail-type" = ["Step Functions Execution Status Change"]
        detail = {
          stateMachineArn = local.notified_machines
          status          = ["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED"]
        }
      }
    }
    access = {
      description = "Spawnpoint access events as notifications."
      pattern     = { source = ["spawnpoint.access"], "detail-type" = ["Game Invitation", "Access Approved"] }
    }
    direct = {
      description = "Notifications any Spawnpoint component sends by topic."
      pattern     = { source = ["spawnpoint.notify"] }
    }
  }

  name          = "spawnpoint-notifications-${each.key}"
  description   = each.value.description
  event_pattern = jsonencode(each.value.pattern)
}

resource "aws_cloudwatch_event_target" "notifications" {
  for_each = aws_cloudwatch_event_rule.notifications
  rule     = each.value.name
  arn      = aws_lambda_function.router.arn
}

resource "aws_lambda_permission" "notifications" {
  for_each      = aws_cloudwatch_event_rule.notifications
  statement_id  = "AllowEventBridge-${each.key}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.router.function_name
  principal     = "events.amazonaws.com"
  source_arn    = each.value.arn
}

resource "aws_sns_topic_subscription" "alerts" {
  topic_arn = data.aws_sns_topic.alerts.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.router.arn
}

resource "aws_lambda_permission" "alerts" {
  statement_id  = "AllowAlertTopic"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.router.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = data.aws_sns_topic.alerts.arn
}

# A router that fails loses notifications; the alert topic says so.
resource "aws_cloudwatch_metric_alarm" "router_errors" {
  alarm_name          = "${local.router_name}-errors"
  alarm_description   = "The notification router failed; some notifications did not reach an inbox."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.router.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [data.aws_sns_topic.alerts.arn]
}
