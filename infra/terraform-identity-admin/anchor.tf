# The role that applies this root from the owner-approved
# production-identity-admin environment. Its path keeps its ARN outside both
# role/spawnpoint-* (the deploy role's reach) and role/spawnpoint-github-*
# (the identity job's reach). It may change the identity-admin role and this
# root's state, nothing else, and never itself: a change to this file is still
# applied by hand, and the apply script refuses a plan that touches it.
locals {
  anchor_subject     = "${var.github_repository_subject}:environment:production-identity-admin"
  anchor_arn         = "arn:aws:iam::${local.account_id}:role/anchor/spawnpoint-identity-anchor"
  anchor_state_arn   = "${local.state_bucket_arn}/spawnpoint/identity-admin.tfstate"
  identity_admin_arn = local.self_arn
}

data "aws_iam_policy_document" "identity_anchor_assume_role" {
  statement {
    sid     = "OnlyOwnerApprovedAnchorRuns"
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [local.oidc_provider_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = [local.anchor_subject]
    }
  }
}

resource "aws_iam_role" "identity_anchor" {
  name                 = "spawnpoint-identity-anchor"
  path                 = "/anchor/"
  description          = "Applies infra/terraform-identity-admin from the owner-approved production-identity-admin environment; changes only the identity-admin role, never itself."
  assume_role_policy   = data.aws_iam_policy_document.identity_anchor_assume_role.json
  max_session_duration = 3600

  tags = {
    Name    = "spawnpoint-identity-anchor"
    Purpose = "identity-admin-apply"
  }
}

data "aws_iam_policy_document" "identity_anchor" {
  statement {
    sid       = "ReadAndWriteOnlyTheAnchorState"
    effect    = "Allow"
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = [local.anchor_state_arn, "${local.anchor_state_arn}.tflock"]
  }

  statement {
    sid       = "ListTheStateBucket"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [local.state_bucket_arn]
  }

  statement {
    sid       = "ReleaseOnlyTheAnchorLock"
    effect    = "Allow"
    actions   = ["s3:DeleteObject"]
    resources = ["${local.anchor_state_arn}.tflock"]
  }

  # Create and update, never delete, as the identity job does.
  statement {
    sid    = "ManageOnlyTheIdentityAdmin"
    effect = "Allow"
    actions = [
      "iam:CreateRole",
      "iam:GetRole",
      "iam:GetRolePolicy",
      "iam:ListAttachedRolePolicies",
      "iam:ListInstanceProfilesForRole",
      "iam:ListRolePolicies",
      "iam:ListRoleTags",
      "iam:PutRolePolicy",
      "iam:TagRole",
      "iam:UntagRole",
      "iam:UpdateAssumeRolePolicy",
      "iam:UpdateRole",
      "iam:UpdateRoleDescription",
    ]
    resources = [local.identity_admin_arn]
  }

  # Terraform refreshes this file's resources in every plan.
  statement {
    sid       = "ReadItself"
    effect    = "Allow"
    actions   = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies", "iam:ListRolePolicies", "iam:ListRoleTags"]
    resources = [local.anchor_arn]
  }

  statement {
    sid       = "KnowWhoItIs"
    effect    = "Allow"
    actions   = ["sts:GetCallerIdentity"]
    resources = ["*"]
  }

  statement {
    sid       = "NeverChangeItself"
    effect    = "Deny"
    actions   = ["iam:Put*", "iam:Update*", "iam:Attach*", "iam:Detach*", "iam:Tag*", "iam:Untag*", "iam:Delete*", "iam:PassRole"]
    resources = [local.anchor_arn]
  }
}

resource "aws_iam_role_policy" "identity_anchor" {
  name   = "spawnpoint-identity-anchor"
  role   = aws_iam_role.identity_anchor.id
  policy = data.aws_iam_policy_document.identity_anchor.json
}

output "identity_anchor_role_arn" {
  description = "Set this as AWS_IDENTITY_ANCHOR_ROLE_ARN in the owner-reviewed production-identity-admin environment."
  value       = aws_iam_role.identity_anchor.arn
}
