data "aws_caller_identity" "current" {}

# The trust anchor of the deployment pipeline. The identity defined here may
# change the GitHub identities in ../terraform-github and nothing else, and
# nothing in that root — or in any pipeline run — can change this one: it is
# applied by hand, its own ARN is denied to itself, and the deployment identity
# is denied from touching it. Everything else the pipeline does can therefore
# be automated without the automation being able to widen its own reach.
locals {
  account_id          = data.aws_caller_identity.current.account_id
  identity_subject    = "${var.github_repository_subject}:environment:production-identity"
  oidc_provider_arn   = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com"
  github_roles_arn    = "arn:aws:iam::${local.account_id}:role/spawnpoint-github-*"
  self_arn            = "arn:aws:iam::${local.account_id}:role/spawnpoint-github-identity-admin"
  state_bucket_arn    = "arn:aws:s3:::spawnpoint-tfstate-${local.account_id}"
  identity_state_arn  = "${local.state_bucket_arn}/spawnpoint/github-oidc.tfstate"
  deploy_policies_arn = "arn:aws:iam::${local.account_id}:policy/spawnpoint-github-deploy-*"
}

# The OIDC provider itself is owned by ../terraform-github; this root names its
# ARN and owns nothing that root manages, so neither can rewrite the other.
data "aws_iam_policy_document" "identity_admin_assume_role" {
  statement {
    sid     = "OnlyOwnerApprovedIdentityRuns"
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
      values   = [local.identity_subject]
    }
  }
}

resource "aws_iam_role" "github_identity_admin" {
  name                 = "spawnpoint-github-identity-admin"
  description          = "Applies infra/terraform-github from the owner-approved production-identity environment; changes no other identity and never itself."
  assume_role_policy   = data.aws_iam_policy_document.identity_admin_assume_role.json
  max_session_duration = 3600

  tags = {
    Name    = "spawnpoint-github-identity-admin"
    Purpose = "github-identity-apply"
  }
}

data "aws_iam_policy_document" "identity_admin" {
  statement {
    sid       = "ReadAndWriteOnlyTheIdentityState"
    effect    = "Allow"
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = [local.identity_state_arn, "${local.identity_state_arn}.tflock"]
  }

  statement {
    sid       = "ListTheStateBucket"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [local.state_bucket_arn]
  }

  statement {
    sid       = "ReleaseOnlyTheIdentityLock"
    effect    = "Allow"
    actions   = ["s3:DeleteObject"]
    resources = ["${local.identity_state_arn}.tflock"]
  }

  # Create and update, never delete: retiring an identity is a hand apply.
  statement {
    sid    = "ManageOnlyTheGitHubIdentities"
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
    resources = [local.github_roles_arn]
  }

  statement {
    sid    = "ManageOnlyTheGitHubOidcProvider"
    effect = "Allow"
    actions = [
      "iam:AddClientIDToOpenIDConnectProvider",
      "iam:CreateOpenIDConnectProvider",
      "iam:GetOpenIDConnectProvider",
      "iam:ListOpenIDConnectProviderTags",
      "iam:RemoveClientIDFromOpenIDConnectProvider",
      "iam:TagOpenIDConnectProvider",
      "iam:UntagOpenIDConnectProvider",
      "iam:UpdateOpenIDConnectProviderThumbprint",
    ]
    resources = [local.oidc_provider_arn]
  }

  # The workload boundary (infra/terraform-github) is the identity job's, never
  # the deploy role's: a role that could rewrite it could lift it.
  statement {
    sid    = "ManageOnlyTheWorkloadBoundary"
    effect = "Allow"
    actions = [
      "iam:CreatePolicy",
      "iam:CreatePolicyVersion",
      "iam:GetPolicy",
      "iam:GetPolicyVersion",
      "iam:ListPolicyVersions",
      "iam:TagPolicy",
      "iam:UntagPolicy",
    ]
    resources = [
      "arn:aws:iam::${local.account_id}:policy/spawnpoint-workload-boundary",
      local.deploy_policies_arn,
    ]
  }

  # IAM keeps five versions of a policy; Terraform removes the oldest before it
  # writes a sixth. The version in use cannot be deleted, so this removes
  # history, never a right. The only delete this job may make.
  statement {
    sid     = "PruneOldVersionsOfTheManagedPolicies"
    effect  = "Allow"
    actions = ["iam:DeletePolicyVersion"]
    resources = [
      "arn:aws:iam::${local.account_id}:policy/spawnpoint-workload-boundary",
      local.deploy_policies_arn,
    ]
  }

  # The deploy role's largest grants are managed policies (one inline limit
  # per role); only they may be attached to it, and only by this job.
  statement {
    sid       = "AttachOnlyTheDeployPolicies"
    effect    = "Allow"
    actions   = ["iam:AttachRolePolicy", "iam:DetachRolePolicy"]
    resources = ["arn:aws:iam::${local.account_id}:role/spawnpoint-github-deploy"]

    condition {
      test     = "ArnLike"
      variable = "iam:PolicyARN"
      values   = [local.deploy_policies_arn]
    }
  }

  statement {
    sid       = "KnowWhoItIs"
    effect    = "Allow"
    actions   = ["sts:GetCallerIdentity"]
    resources = ["*"]
  }

  # Its own trust and permissions live in this root, applied by hand. The deny
  # keeps a run of the identity job away from them even if the allow above were
  # ever widened by mistake: its name matches spawnpoint-github-*.
  statement {
    sid       = "NeverTouchItself"
    effect    = "Deny"
    actions   = ["iam:*"]
    resources = [local.self_arn]
  }

  statement {
    sid       = "NeverTouchTheAnchor"
    effect    = "Deny"
    actions   = ["iam:*"]
    resources = ["arn:aws:iam::${local.account_id}:role/anchor/*"]
  }
}

resource "aws_iam_role_policy" "github_identity_admin" {
  name   = "spawnpoint-github-identity-admin"
  role   = aws_iam_role.github_identity_admin.id
  policy = data.aws_iam_policy_document.identity_admin.json
}
