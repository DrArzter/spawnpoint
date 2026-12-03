mock_provider "aws" {
  override_during = plan

  override_data {
    target = data.aws_caller_identity.current
    values = {
      account_id = "123456789012"
    }
  }

  override_data {
    target = data.aws_dynamodb_table.access
    values = {
      name = "spawnpoint-access"
      arn  = "arn:aws:dynamodb:eu-central-1:123456789012:table/spawnpoint-access"
    }
  }

  override_data {
    target = data.aws_sns_topic.alerts
    values = {
      arn = "arn:aws:sns:eu-central-1:123456789012:spawnpoint-alert"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.lambda_assume_role
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.router
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
}

run "the_table_keeps_thirty_days_and_streams_for_the_panel" {
  command = plan

  assert {
    condition = (
      aws_dynamodb_table.notifications.name == "spawnpoint-notifications" &&
      aws_dynamodb_table.notifications.billing_mode == "PAY_PER_REQUEST" &&
      one(aws_dynamodb_table.notifications.ttl).attribute_name == "ttl" &&
      one(aws_dynamodb_table.notifications.ttl).enabled
    )
    error_message = "Events and entries expire through the ttl attribute, on demand."
  }

  assert {
    condition     = aws_dynamodb_table.notifications.stream_enabled && aws_dynamodb_table.notifications.stream_view_type == "NEW_IMAGE"
    error_message = "The panel's reload follows the table's stream (ADR-0104)."
  }
}

run "every_source_reaches_the_router" {
  command = plan

  assert {
    condition     = toset(keys(aws_cloudwatch_event_rule.notifications)) == toset(["executions", "access", "direct"])
    error_message = "Executions, access events and direct notifications each have a rule."
  }

  assert {
    condition     = jsondecode(aws_cloudwatch_event_rule.notifications["direct"].event_pattern).source == ["spawnpoint.notify"]
    error_message = "Any component notifies through the spawnpoint.notify source (ADR-0113)."
  }

  assert {
    condition     = aws_sns_topic_subscription.alerts.protocol == "lambda" && aws_sns_topic_subscription.alerts.topic_arn == "arn:aws:sns:eu-central-1:123456789012:spawnpoint-alert"
    error_message = "Every alert on the alert topic becomes a notification."
  }

  assert {
    condition = (
      aws_lambda_function.router.environment[0].variables.NOTIFICATIONS_TABLE == "spawnpoint-notifications" &&
      aws_lambda_function.router.environment[0].variables.ACCESS_TABLE_NAME == "spawnpoint-access"
    )
    error_message = "The router writes the notifications table and reads the audience from the access table."
  }

  assert {
    condition     = aws_cloudwatch_log_group.router.retention_in_days == 14
    error_message = "Router logs keep 14 days, like every other group."
  }
}
