variables {
  github_repository_subject = "repo:example@1/spawnpoint@2"
}

mock_provider "aws" {
  override_during = plan

  override_data {
    target = data.aws_caller_identity.current
    values = {
      account_id = "123456789012"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.identity_admin_assume_role
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.identity_admin
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.identity_anchor_assume_role
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.identity_anchor
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
}

run "trusts_only_the_owner_approved_identity_environment" {
  command = plan

  assert {
    condition     = local.identity_subject == "repo:example@1/spawnpoint@2:environment:production-identity"
    error_message = "The identity job must run under this repository's subject and the production-identity environment."
  }

  assert {
    condition     = aws_iam_role.github_identity_admin.name == "spawnpoint-github-identity-admin"
    error_message = "The deploy identity's denies name this role; renaming it would open the loop they close."
  }

  assert {
    condition     = aws_iam_role.github_identity_admin.max_session_duration == 3600
    error_message = "Applying one small root does not need a session longer than one hour."
  }
}

run "changes_only_the_github_identities_and_never_deletes_or_touches_itself" {
  command = plan

  assert {
    condition = alltrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      coalesce(statement.effect, "Allow") != "Allow" || length([for action in statement.actions : action if can(regex("^iam:Delete", action)) && action != "iam:DeletePolicyVersion"]) == 0
    ])
    error_message = "Retiring an identity is a hand apply; the identity job may create and update, never delete."
  }

  assert {
    condition = alltrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      coalesce(statement.effect, "Allow") != "Allow" || !contains(statement.actions, "iam:DeletePolicyVersion") ||
      (length(statement.actions) == 1 && alltrue([for resource in statement.resources : can(regex(":policy/spawnpoint-workload-boundary$|:policy/spawnpoint-github-deploy-\\*$", resource))]))
    ])
    error_message = "The identity job may delete only old versions of its own managed policies, in a statement of its own."
  }

  assert {
    condition = alltrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      coalesce(statement.effect, "Allow") != "Allow" ||
      length([for action in statement.actions : action if startswith(action, "iam:")]) == 0 ||
      alltrue([for resource in statement.resources : can(regex(":role/spawnpoint-github-\\*$|:oidc-provider/token\\.actions\\.githubusercontent\\.com$|:policy/spawnpoint-workload-boundary$|:policy/spawnpoint-github-deploy-\\*$|:role/spawnpoint-github-deploy$", resource))])
    ])
    error_message = "Every IAM permission must be scoped to the spawnpoint-github-* roles, the GitHub OIDC provider or the workload boundary."
  }

  assert {
    condition = anytrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      coalesce(statement.effect, "Allow") == "Deny" && contains(statement.actions, "iam:*") &&
      alltrue([for resource in statement.resources : endswith(resource, ":role/spawnpoint-github-identity-admin")])
    ])
    error_message = "The identity job must be unable to change its own trust or permissions."
  }

  assert {
    condition = alltrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      length([for action in statement.actions : action if can(regex("^s3:(Get|Put|Delete)Object", action))]) == 0 ||
      alltrue([for resource in statement.resources : can(regex("/spawnpoint/github-oidc\\.tfstate(\\.tflock)?$", resource))])
    ])
    error_message = "The identity job may read and write only the GitHub identities' own state object and its lock."
  }
}

run "the_anchor_applies_only_the_identity_admin_and_never_itself" {
  command = plan

  assert {
    condition     = local.anchor_subject == "repo:example@1/spawnpoint@2:environment:production-identity-admin"
    error_message = "The anchor must run only under the owner-approved production-identity-admin environment."
  }

  assert {
    condition     = aws_iam_role.identity_anchor.path == "/anchor/" && !startswith(aws_iam_role.identity_anchor.name, "spawnpoint-github-")
    error_message = "The anchor's ARN must stay outside role/spawnpoint-* and role/spawnpoint-github-*, the deploy and identity roles' reach."
  }

  assert {
    condition = alltrue([
      for statement in data.aws_iam_policy_document.identity_anchor.statement :
      coalesce(statement.effect, "Allow") != "Allow" ||
      length([for action in statement.actions : action if can(regex("^iam:(Delete|Put|Update|Create|Attach|Tag|Untag)", action))]) == 0 ||
      alltrue([for resource in statement.resources : endswith(resource, ":role/spawnpoint-github-identity-admin")])
    ])
    error_message = "The anchor may change the identity-admin role and nothing else."
  }

  assert {
    condition = anytrue([
      for statement in data.aws_iam_policy_document.identity_anchor.statement :
      statement.effect == "Deny" && contains(statement.actions, "iam:Put*") && contains(statement.actions, "iam:Update*") &&
      alltrue([for resource in statement.resources : endswith(resource, ":role/anchor/spawnpoint-identity-anchor")])
    ])
    error_message = "The anchor must be unable to change its own trust or permissions."
  }
}

run "attaches_only_the_deploy_policies_to_the_deploy_role" {
  command = plan

  assert {
    condition = anytrue([
      for statement in data.aws_iam_policy_document.identity_admin.statement :
      statement.sid == "AttachOnlyTheDeployPolicies" &&
      toset(statement.resources) == toset(["arn:aws:iam::123456789012:role/spawnpoint-github-deploy"]) &&
      anytrue([for condition in statement.condition : condition.variable == "iam:PolicyARN" && contains(condition.values, "arn:aws:iam::123456789012:policy/spawnpoint-github-deploy-*")])
    ])
    error_message = "The identity job may attach only the deploy role's own managed policies, and only to the deploy role."
  }
}
