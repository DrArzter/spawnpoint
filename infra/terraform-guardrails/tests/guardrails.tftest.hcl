mock_provider "aws" {
  override_during = plan

  override_data {
    target = data.aws_caller_identity.current
    values = {
      account_id = "123456789012"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.alerts
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.alerts_key
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = module.workload_boundary.data.aws_iam_policy_document.project_fence
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = module.workload_boundary.data.aws_iam_policy_document.workload_boundary
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.audit
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
}

variables {
  alert_email = "owner@example.com"
}

run "budget_and_topic_guard_the_account" {
  command = plan

  assert {
    condition     = aws_sns_topic.alerts.name == "spawnpoint-alert"
    error_message = "Every alerting service converges on the one spawnpoint-alert topic."
  }

  assert {
    condition     = aws_kms_key.alerts.enable_key_rotation == true && aws_kms_alias.alerts.name == "alias/spawnpoint-alert"
    error_message = "The alert topic is encrypted with its own rotating key; the AWS-managed SNS key would refuse every alerting service."
  }

  assert {
    condition = (
      aws_sns_topic_subscription.alerts_email.protocol == "email" &&
      aws_sns_topic_subscription.alerts_email.endpoint == "owner@example.com"
    )
    error_message = "The alert email must be subscribed to the topic; unconfirmed means silently undelivered."
  }

  assert {
    condition     = tonumber(aws_budgets_budget.monthly.limit_amount) == 20 && aws_budgets_budget.monthly.time_unit == "MONTHLY"
    error_message = "The monthly budget must default to the documented $20 line."
  }

  assert {
    condition = toset([
      for n in aws_budgets_budget.monthly.notification : n.notification_type
    ]) == toset(["FORECASTED", "ACTUAL"])
    error_message = "Both thresholds are required: forecast catches a runaway early, actual is the backstop."
  }

  # The topic ARN is computed — unknown at plan under the mock provider — so
  # equality against it cannot be asserted here (the same lesson as the
  # notifier's rule assertions). What plan does know: every notification names
  # exactly one SNS subscriber and no email subscribers, which is the shape
  # that guarantees convergence on the one topic this root creates.
  assert {
    condition = alltrue([
      for n in aws_budgets_budget.monthly.notification :
      length(n.subscriber_sns_topic_arns) == 1 && length(coalesce(n.subscriber_email_addresses, [])) == 0
    ])
    error_message = "Budget alerts must go through the SNS topic, where later alarms and adapters also converge."
  }

  assert {
    condition     = one(aws_budgets_budget.monthly.cost_types).include_credit == false
    error_message = "The budget must measure cost before credits, or Free Plan credits mute it entirely."
  }

  assert {
    condition     = length(aws_ce_anomaly_monitor.services) == 1 && length(aws_ce_anomaly_subscription.services) == 1
    error_message = "Anomaly detection is expected in the default plan."
  }

  assert {
    condition     = aws_ce_anomaly_subscription.services[0].frequency == "IMMEDIATE"
    error_message = "Individual anomaly alerts must be immediate; email-only delivery works just for summaries."
  }
}

run "budget_counts_the_whole_account_by_default" {
  command = plan

  assert {
    condition     = length(aws_budgets_budget.monthly.cost_filter) == 0
    error_message = "In an account of its own the budget counts every cost."
  }
}

run "budget_can_count_only_spawnpoint" {
  command = plan

  variables {
    budget_counts_only_spawnpoint = true
  }

  assert {
    condition = (
      length(aws_budgets_budget.monthly.cost_filter) == 1 &&
      one(aws_budgets_budget.monthly.cost_filter).name == "TagKeyValue" &&
      one(aws_budgets_budget.monthly.cost_filter).values == tolist(["user:Project$spawnpoint"])
    )
    error_message = "In a shared account the budget counts only costs tagged Project=spawnpoint."
  }
}

run "anomaly_detection_can_wait_for_cost_explorer" {
  command = plan

  variables {
    enable_anomaly_detection = false
  }

  assert {
    condition     = length(aws_ce_anomaly_monitor.services) == 0 && length(aws_ce_anomaly_subscription.services) == 0
    error_message = "With anomaly detection disabled, only the budget and topic are planned."
  }

  assert {
    condition     = aws_sns_topic.alerts.name == "spawnpoint-alert"
    error_message = "The topic and budget must not depend on the anomaly toggle."
  }
}

run "the_account_keeps_an_audit_trail_and_requires_imdsv2" {
  command = plan

  assert {
    condition = (
      aws_cloudtrail.audit.is_multi_region_trail &&
      aws_cloudtrail.audit.include_global_service_events &&
      aws_cloudtrail.audit.enable_log_file_validation &&
      aws_s3_bucket.audit.bucket == "spawnpoint-audit-123456789012"
    )
    error_message = "One validated trail records management events of every region into the audit bucket."
  }

  assert {
    condition     = aws_ec2_instance_metadata_defaults.imdsv2.http_tokens == "required"
    error_message = "An instance that names no metadata setting gets IMDSv2."
  }
}

run "production_leaves_the_workload_boundary_to_the_identity_root" {
  command = plan

  assert {
    condition     = length(aws_iam_policy.workload_boundary) == 0
    error_message = "In production the identity root owns spawnpoint-workload-boundary; this root must not create a second one."
  }
}

run "an_install_creates_the_workload_boundary" {
  command = plan

  variables {
    create_workload_boundary = true
  }

  assert {
    condition     = length(aws_iam_policy.workload_boundary) == 1 && aws_iam_policy.workload_boundary[0].name == "spawnpoint-workload-boundary"
    error_message = "An install has no identity root, so this root creates the boundary every workload role names."
  }
}
