data "aws_iam_policy_document" "step_functions_assume_role" {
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
      values   = [data.aws_caller_identity.current.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:states:${var.aws_region}:${data.aws_caller_identity.current.account_id}:stateMachine:spawnpoint-*"]
    }
  }
}

resource "aws_iam_role" "start_workflow" {
  permissions_boundary = local.workload_boundary_arn

  name               = "spawnpoint-start-workflow"
  assume_role_policy = data.aws_iam_policy_document.step_functions_assume_role.json

  tags = {
    Name = "spawnpoint-start-workflow"
  }
}

data "aws_iam_policy_document" "start_workflow" {
  # The record of its own run, and of its parent and root (ADR-0105); only record keys.
  statement {
    sid       = "WriteOperationRecords"
    actions   = ["dynamodb:UpdateItem"]
    resources = ["arn:aws:dynamodb:${var.aws_region}:${data.aws_caller_identity.current.account_id}:table/${var.control_plane_view_table_name}"]

    condition {
      test     = "ForAllValues:StringLike"
      variable = "dynamodb:LeadingKeys"
      values   = ["OPERATION#*"]
    }
  }

  statement {
    sid = "ReadHostState"

    actions = [
      "ec2:DescribeInstances",
      "ssm:DescribeInstanceInformation",
      "ssm:GetCommandInvocation",
    ]
    resources = ["*"]
  }

  # The persistent host is admitted by its Name tag (ADR-0100): the panel may
  # have deleted it, and no grant names an instance that is gone.
  statement {
    sid       = "StartOnlySpawnpointHost"
    actions   = ["ec2:StartInstances"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ec2:ResourceTag/Name"
      values   = [local.persistent_host_name]
    }
  }

  statement {
    sid       = "RunOnlyApprovedDocument"
    actions   = ["ssm:SendCommand"]
    resources = [aws_ssm_document.start_session.arn]
  }

  statement {
    sid       = "RunOnSpawnpointHost"
    actions   = ["ssm:SendCommand"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/Name"
      values   = [local.persistent_host_name]
    }
  }

  # A host the control plane launched (ADR-0054) carries the fleet tag, and
  # that tag — never the instance id — is what admits it here.
  statement {
    sid       = "StartLaunchedHosts"
    actions   = ["ec2:StartInstances"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ec2:ResourceTag/ManagedBy"
      values   = ["spawnpoint-fleet"]
    }
  }

  statement {
    sid       = "RunApprovedDocumentOnLaunchedHosts"
    actions   = ["ssm:SendCommand"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/ManagedBy"
      values   = ["spawnpoint-fleet"]
    }
  }
}

resource "aws_iam_role_policy" "start_workflow" {
  name   = "spawnpoint-start-workflow"
  role   = aws_iam_role.start_workflow.id
  policy = data.aws_iam_policy_document.start_workflow.json
}

resource "aws_sfn_state_machine" "start_server" {
  name       = "spawnpoint-start-server"
  role_arn   = aws_iam_role.start_workflow.arn
  type       = "STANDARD"
  definition = templatefile("${path.module}/../../workflows/start-server.asl.json", { operation_table_name = var.control_plane_view_table_name })

  tags = {
    Name    = "spawnpoint-start-server"
    Purpose = "on-demand-session-start"
  }
}

resource "aws_iam_role" "stop_workflow" {
  permissions_boundary = local.workload_boundary_arn

  name               = "spawnpoint-stop-workflow"
  assume_role_policy = data.aws_iam_policy_document.step_functions_assume_role.json

  tags = {
    Name = "spawnpoint-stop-workflow"
  }
}

data "aws_iam_policy_document" "stop_workflow" {
  # The record of its own run, and of its parent and root (ADR-0105); only record keys.
  statement {
    sid       = "WriteOperationRecords"
    actions   = ["dynamodb:UpdateItem"]
    resources = ["arn:aws:dynamodb:${var.aws_region}:${data.aws_caller_identity.current.account_id}:table/${var.control_plane_view_table_name}"]

    condition {
      test     = "ForAllValues:StringLike"
      variable = "dynamodb:LeadingKeys"
      values   = ["OPERATION#*"]
    }
  }

  statement {
    sid = "ReadHostState"

    actions = [
      "ec2:DescribeInstances",
      "ssm:DescribeInstanceInformation",
      "ssm:GetCommandInvocation",
    ]
    resources = ["*"]
  }

  statement {
    sid       = "StopOnlySpawnpointHost"
    actions   = ["ec2:StopInstances"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ec2:ResourceTag/Name"
      values   = [local.persistent_host_name]
    }
  }

  statement {
    sid       = "RunOnlyApprovedDocument"
    actions   = ["ssm:SendCommand"]
    resources = [aws_ssm_document.stop_session.arn]
  }

  statement {
    sid       = "RunOnSpawnpointHost"
    actions   = ["ssm:SendCommand"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/Name"
      values   = [local.persistent_host_name]
    }
  }

  statement {
    sid       = "StopLaunchedHosts"
    actions   = ["ec2:StopInstances"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ec2:ResourceTag/ManagedBy"
      values   = ["spawnpoint-fleet"]
    }
  }

  statement {
    sid       = "RunApprovedDocumentOnLaunchedHosts"
    actions   = ["ssm:SendCommand"]
    resources = [local.fleet_host_instance_arn_pattern]

    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/ManagedBy"
      values   = ["spawnpoint-fleet"]
    }
  }
}

resource "aws_iam_role_policy" "stop_workflow" {
  name   = "spawnpoint-stop-workflow"
  role   = aws_iam_role.stop_workflow.id
  policy = data.aws_iam_policy_document.stop_workflow.json
}

resource "aws_sfn_state_machine" "stop_server" {
  name       = "spawnpoint-stop-server"
  role_arn   = aws_iam_role.stop_workflow.arn
  type       = "STANDARD"
  definition = templatefile("${path.module}/../../workflows/stop-server.asl.json", { operation_table_name = var.control_plane_view_table_name })

  tags = {
    Name    = "spawnpoint-stop-server"
    Purpose = "verified-session-stop"
  }
}
