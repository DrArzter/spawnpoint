# One definition of the project fence and the workload boundary. The identity
# root (terraform-github) applies both in production; the guardrails root applies
# the boundary in an install that has no identity root (ADR-0112).

# Spawnpoint identities reach only what is tagged, named or recorded as Spawnpoint, whatever their own policies allow:
# an explicit Deny wins over any Allow. Every Spawnpoint root tags with
# Project = spawnpoint and names with spawnpoint-*, so the fence never stands in Spawnpoint's own way.
data "aws_iam_policy_document" "project_fence" {
  # A resource that names another project is not Spawnpoint's. An untagged one is left to each identity's own policies.
  statement {
    sid       = "NeverTouchAnotherProject"
    effect    = "Deny"
    actions   = ["*"]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "aws:ResourceTag/Project"
      values   = ["false"]
    }

    condition {
      test     = "StringNotEquals"
      variable = "aws:ResourceTag/Project"
      values   = ["spawnpoint"]
    }
  }

  # Nor does Spawnpoint create a resource in another project's name.
  statement {
    sid       = "NeverLabelAnotherProject"
    effect    = "Deny"
    actions   = ["*"]
    resources = ["*"]

    condition {
      test     = "Null"
      variable = "aws:RequestTag/Project"
      values   = ["false"]
    }

    condition {
      test     = "StringNotEquals"
      variable = "aws:RequestTag/Project"
      values   = ["spawnpoint"]
    }
  }

  # S3 objects carry no bucket tag to check, so buckets are fenced by name.
  statement {
    sid    = "WriteOnlySpawnpointBuckets"
    effect = "Deny"
    actions = [
      "s3:AbortMultipartUpload",
      "s3:CreateBucket",
      "s3:Delete*",
      "s3:Put*",
      "s3:Replicate*",
      "s3:RestoreObject",
    ]
    not_resources = [
      "arn:aws:s3:::spawnpoint-*",
      "arn:aws:s3:::spawnpoint-*/*",
    ]
  }

  # Route 53 checks no resource tags, so records are fenced by name: a change that touches any record outside the
  # Spawnpoint zone is refused whole.
  statement {
    sid       = "ChangeOnlySpawnpointRecords"
    effect    = "Deny"
    actions   = ["route53:ChangeResourceRecordSets"]
    resources = ["*"]

    condition {
      test     = "ForAnyValue:StringNotLike"
      variable = "route53:ChangeResourceRecordSetsNormalizedRecordNames"
      # With no zone of its own, Spawnpoint has no record to change: the one name matches none.
      values = var.dns_zone_name == "" ? ["spawnpoint.invalid"] : [var.dns_zone_name, "*.${var.dns_zone_name}"]
    }
  }
}

# The most a role the deploy role creates may ever do, whatever its own policy
# says: no identity or account changes, and no switching off the audit trail.
# A workload that needs one of these is designed in this stack instead.
data "aws_iam_policy_document" "workload_boundary" {
  # Every workload role stands inside the same fence as the deploy role.
  source_policy_documents = [data.aws_iam_policy_document.project_fence.json]

  statement {
    sid       = "WorkloadsMayUseServices"
    effect    = "Allow"
    actions   = ["*"]
    resources = ["*"]
  }

  statement {
    sid    = "WorkloadsNeverChangeIdentities"
    effect = "Deny"
    actions = [
      "iam:Add*",
      "iam:Attach*",
      "iam:Change*",
      "iam:Create*",
      "iam:Delete*",
      "iam:Detach*",
      "iam:Put*",
      "iam:Remove*",
      "iam:Set*",
      "iam:Tag*",
      "iam:Untag*",
      "iam:Update*",
      "iam:Upload*",
      "organizations:*",
      "account:*",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "WorkloadsNeverSilenceTheTrail"
    effect = "Deny"
    actions = [
      "cloudtrail:DeleteTrail",
      "cloudtrail:PutEventSelectors",
      "cloudtrail:StopLogging",
      "cloudtrail:UpdateTrail",
    ]
    resources = ["*"]
  }
}
