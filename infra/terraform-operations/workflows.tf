data "aws_iam_policy_document" "promote_workflow_assume_role" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:states:${var.aws_region}:${local.account_id}:stateMachine:spawnpoint-promote-release"]
    }
  }
}

resource "aws_iam_role" "promote_workflow" {
  permissions_boundary = local.workload_boundary_arn

  name               = "spawnpoint-promote-release"
  assume_role_policy = data.aws_iam_policy_document.promote_workflow_assume_role.json

  tags = {
    Name = "spawnpoint-promote-release"
  }
}

data "aws_iam_policy_document" "promote_workflow" {
  # The record of its own run, and of its parent and root (ADR-0105); only record keys.
  statement {
    sid       = "WriteOperationRecords"
    actions   = ["dynamodb:UpdateItem"]
    resources = [local.control_plane_view_table_arn]

    condition {
      test     = "ForAllValues:StringLike"
      variable = "dynamodb:LeadingKeys"
      values   = ["OPERATION#*"]
    }
  }

  statement {
    sid       = "ReadLifecycle"
    actions   = ["lambda:InvokeFunction"]
    resources = [local.lifecycle_v2_coordinator_arn]
  }

  statement {
    sid       = "VerifyPublishedRelease"
    actions   = ["s3:GetObject"]
    resources = ["${data.aws_s3_bucket.releases.arn}/releases/*"]
  }

  statement {
    sid       = "MutateReleaseState"
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.release_state.arn]
  }

  statement {
    sid     = "StartOnlyLifecycleV2Children"
    actions = ["states:StartExecution"]
    resources = [
      local.lifecycle_v2_start_arn,
      local.lifecycle_v2_stop_arn,
    ]
  }

  statement {
    sid = "WatchChildExecutions"

    actions = [
      "states:DescribeExecution",
      "states:StopExecution",
    ]
    resources = [
      "arn:aws:states:${var.aws_region}:${local.account_id}:execution:spawnpoint-start-server-v2:*",
      "arn:aws:states:${var.aws_region}:${local.account_id}:execution:spawnpoint-stop-server-v2:*",
    ]
  }

  statement {
    sid = "ManagedRuleForSyncExecutions"

    actions = [
      "events:PutRule",
      "events:PutTargets",
      "events:DescribeRule",
    ]
    resources = [
      "arn:aws:events:${var.aws_region}:${local.account_id}:rule/StepFunctionsGetEventsForStepFunctionsExecutionRule",
    ]
  }
}

resource "aws_iam_role_policy" "promote_workflow" {
  name   = "spawnpoint-promote-release"
  role   = aws_iam_role.promote_workflow.id
  policy = data.aws_iam_policy_document.promote_workflow.json
}

resource "aws_sfn_state_machine" "promote_release" {
  name     = "spawnpoint-promote-release"
  role_arn = aws_iam_role.promote_workflow.arn
  type     = "STANDARD"
  definition = templatefile("${path.module}/../../workflows/promote-release.asl.json", {
    release_state_function_arn = local.release_state_function_arn
    coordinator_function_arn   = local.lifecycle_v2_coordinator_arn
    start_v2_state_machine_arn = local.lifecycle_v2_start_arn
    stop_v2_state_machine_arn  = local.lifecycle_v2_stop_arn
    operation_table_name       = var.control_plane_view_table_name
  })

  tags = {
    Name    = "spawnpoint-promote-release"
    Purpose = "release-promotion-with-rollback"
  }
}
