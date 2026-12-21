data "aws_caller_identity" "current" {}

# --- Alert topic: the one place budgets, anomaly detection and later CloudWatch
#     alarms and chat adapters converge on ---

# The topic is encrypted at rest with a key of its own: the AWS-managed SNS key
# cannot grant Budgets, Cost Anomaly Detection or CloudWatch the right to
# publish, so every alert would be refused.
data "aws_iam_policy_document" "alerts_key" {
  statement {
    sid       = "AccountAdministersTheKey"
    effect    = "Allow"
    actions   = ["kms:*"]
    resources = ["*"]

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"]
    }
  }

  statement {
    sid       = "AlertingServicesEncryptForTheTopic"
    effect    = "Allow"
    actions   = ["kms:GenerateDataKey*", "kms:Decrypt"]
    resources = ["*"]

    principals {
      type = "Service"
      identifiers = [
        "budgets.amazonaws.com",
        "cloudwatch.amazonaws.com",
        "costalerts.amazonaws.com",
      ]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_kms_key" "alerts" {
  description             = "Encrypts the spawnpoint-alert topic"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.alerts_key.json

  tags = {
    Name    = "spawnpoint-alert"
    Purpose = "alert-topic-encryption"
  }
}

resource "aws_kms_alias" "alerts" {
  name          = "alias/spawnpoint-alert"
  target_key_id = aws_kms_key.alerts.key_id
}

resource "aws_sns_topic" "alerts" {
  name              = "spawnpoint-alert"
  kms_master_key_id = aws_kms_key.alerts.arn

  tags = {
    Name    = "spawnpoint-alert"
    Purpose = "cost-and-operational-alerts"
  }
}

data "aws_iam_policy_document" "alerts" {
  statement {
    sid       = "AllowServiceAlertsToPublish"
    effect    = "Allow"
    actions   = ["SNS:Publish"]
    resources = [aws_sns_topic.alerts.arn]

    # Each alerting service is a distinct principal: Budgets, Cost Anomaly
    # Detection and the CloudWatch alarms of ../terraform. One statement lists them.
    principals {
      type = "Service"
      identifiers = [
        "budgets.amazonaws.com",
        "cloudwatch.amazonaws.com",
        "costalerts.amazonaws.com",
      ]
    }

    # Scope the grant to alerts raised on behalf of THIS account, so neither
    # service can be induced to publish here on behalf of another account.
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "alerts" {
  arn    = aws_sns_topic.alerts.arn
  policy = data.aws_iam_policy_document.alerts.json
}

# Created PendingConfirmation. Terraform cannot confirm an email subscription;
# the recipient clicks the link once. That click is the only step this root
# leaves to a human.
resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# --- Budget: forecasted catches a runaway days early, actual is the backstop ---

resource "aws_budgets_budget" "monthly" {
  # The name the budget was created with by hand; a new name would replace it.
  name         = "20$/Month"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Measure cost BEFORE credits, so the budget still fires on a runaway while
  # Free Plan credits would otherwise net the reported amount to zero. See
  # docs/aws-account-checklist.md.
  cost_types {
    include_credit = false
    include_refund = false
  }

  # In an account other projects share, this budget counts only Spawnpoint; the account total is the launch pad's.
  dynamic "cost_filter" {
    for_each = var.budget_counts_only_spawnpoint ? [1] : []
    content {
      name   = "TagKeyValue"
      values = ["user:Project$spawnpoint"]
    }
  }

  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 100
    threshold_type            = "PERCENTAGE"
    notification_type         = "FORECASTED"
    subscriber_sns_topic_arns = [aws_sns_topic.alerts.arn]
  }

  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 100
    threshold_type            = "PERCENTAGE"
    notification_type         = "ACTUAL"
    subscriber_sns_topic_arns = [aws_sns_topic.alerts.arn]
  }

  depends_on = [aws_sns_topic_policy.alerts]
}

# --- Cost anomaly detection: one monitor over all services, immediate alerts
#     via SNS. Optional, because it needs Cost Explorer enabled first ---

resource "aws_ce_anomaly_monitor" "services" {
  count = var.enable_anomaly_detection ? 1 : 0

  name              = "spawnpoint-services"
  monitor_type      = "DIMENSIONAL"
  monitor_dimension = "SERVICE"
}

resource "aws_ce_anomaly_subscription" "services" {
  count = var.enable_anomaly_detection ? 1 : 0

  # The name it was created with by hand; a new name would replace it.
  name             = "Default-Services-Subscription"
  frequency        = "IMMEDIATE"
  monitor_arn_list = [aws_ce_anomaly_monitor.services[0].arn]

  subscriber {
    type    = "SNS"
    address = aws_sns_topic.alerts.arn
  }

  threshold_expression {
    dimension {
      key           = "ANOMALY_TOTAL_IMPACT_ABSOLUTE"
      match_options = ["GREATER_THAN_OR_EQUAL"]
      values        = [tostring(var.anomaly_impact_usd)]
    }
  }

  # IMMEDIATE anomaly alerts must go to SNS, and the topic policy above must
  # already allow costalerts.amazonaws.com, or creation is rejected.
  depends_on = [aws_sns_topic_policy.alerts]
}

# --- Audit trail: who changed what in the account, kept a year ---

# Management events of every region, in a bucket of its own. The deploy role
# may create the trail but never stop, change or delete it
# (infra/terraform-github).
resource "aws_s3_bucket" "audit" {
  bucket = "spawnpoint-audit-${data.aws_caller_identity.current.account_id}"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "audit" {
  bucket                  = aws_s3_bucket.audit.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "audit" {
  bucket = aws_s3_bucket.audit.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "audit" {
  bucket = aws_s3_bucket.audit.id

  rule {
    id     = "keep-a-year"
    status = "Enabled"

    filter {}

    expiration {
      days = 365
    }

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }

  depends_on = [aws_s3_bucket_versioning.audit]
}

data "aws_iam_policy_document" "audit" {
  statement {
    sid       = "TrailChecksTheBucket"
    actions   = ["s3:GetBucketAcl"]
    resources = [aws_s3_bucket.audit.arn]

    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [local.audit_trail_arn]
    }
  }

  statement {
    sid       = "TrailWritesOnlyItsOwnPrefix"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.audit.arn}/AWSLogs/${data.aws_caller_identity.current.account_id}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [local.audit_trail_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "s3:x-amz-acl"
      values   = ["bucket-owner-full-control"]
    }
  }

  statement {
    sid     = "OnlyTls"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.audit.arn,
      "${aws_s3_bucket.audit.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "audit" {
  bucket = aws_s3_bucket.audit.id
  policy = data.aws_iam_policy_document.audit.json
}

locals {
  audit_trail_arn = "arn:aws:cloudtrail:${var.aws_region}:${data.aws_caller_identity.current.account_id}:trail/spawnpoint-audit"
}

resource "aws_cloudtrail" "audit" {
  name                          = "spawnpoint-audit"
  s3_bucket_name                = aws_s3_bucket.audit.id
  is_multi_region_trail         = true
  include_global_service_events = true
  enable_log_file_validation    = true

  depends_on = [aws_s3_bucket_policy.audit]
}

# --- Instance metadata: a new instance that names no setting gets IMDSv2 ---

# The fleet's launch template sets this itself; the default covers an
# instance made any other way. Two hops let a container on the host reach it.
resource "aws_ec2_instance_metadata_defaults" "imdsv2" {
  http_tokens                 = "required"
  http_put_response_hop_limit = 2
}
