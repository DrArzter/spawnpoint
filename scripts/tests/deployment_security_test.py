from __future__ import annotations

import re
import subprocess
import unittest
from pathlib import Path


REPOSITORY = Path(__file__).resolve().parents[2]


class DeploymentSecurityTest(unittest.TestCase):
    def test_deployment_role_has_no_broad_managed_policy(self) -> None:
        terraform = (REPOSITORY / "infra/terraform-github/main.tf").read_text()
        self.assertNotIn("PowerUserAccess", terraform)
        # The deploy role's managed policies are its own documents in this root, never an AWS one.
        attachments = re.findall(r'resource "aws_iam_role_policy_attachment" "github_deploy[^"]*" \{(.*?)\n\}', terraform, re.S)
        self.assertEqual(len(attachments), 3)
        for attachment in attachments:
            self.assertRegex(attachment, r"policy_arn = aws_iam_policy\.github_deploy_(read|build|fence)\.arn")
        self.assertIn("NeverMutateOwnDeploymentIdentity", terraform)

    def test_spawnpoint_identities_stand_inside_the_project_fence(self) -> None:
        terraform = (REPOSITORY / "infra/terraform-github/main.tf").read_text()
        module = (REPOSITORY / "infra/modules/workload-boundary/main.tf").read_text()
        fence = module.split('data "aws_iam_policy_document" "project_fence"', 1)[1].split("\n}\n", 1)[0]
        # Another project's tagged resources, buckets and records are refused by explicit Denies.
        for sid in ("NeverTouchAnotherProject", "NeverLabelAnotherProject", "WriteOnlySpawnpointBuckets", "ChangeOnlySpawnpointRecords"):
            self.assertRegex(fence, rf'sid\s+= "{sid}"\n\s+effect\s+= "Deny"')
        self.assertIn('"arn:aws:s3:::spawnpoint-*"', fence)
        self.assertIn("route53:ChangeResourceRecordSetsNormalizedRecordNames", fence)
        # The deploy role wears it, and so does every workload through the boundary.
        self.assertIn("policy_arn = aws_iam_policy.github_deploy_fence.arn", terraform)
        self.assertIn("policy      = module.workload_boundary.project_fence_json", terraform)
        self.assertIn("policy      = module.workload_boundary.workload_boundary_json", terraform)
        boundary = module.split('data "aws_iam_policy_document" "workload_boundary"', 1)[1].split("\n}\n", 1)[0]
        self.assertIn("source_policy_documents = [data.aws_iam_policy_document.project_fence.json]", boundary)
        identity = (REPOSITORY / ".github/workflows/deploy-identity.yml").read_text()
        self.assertIn("TF_VAR_dns_zone_name: ${{ vars.SPAWNPOINT_DOMAIN }}", identity)

    def test_pull_request_plan_role_is_read_only_and_environment_scoped(self) -> None:
        terraform = (REPOSITORY / "infra/terraform-github/main.tf").read_text()
        plan_policy = terraform.split('data "aws_iam_policy_document" "github_plan_iam"', 1)[1]
        self.assertIn("environment:production-plan", terraform)
        self.assertNotIn('"s3:PutObject"', plan_policy)
        self.assertNotIn('"s3:DeleteObject"', plan_policy)
        self.assertNotIn('"iam:PassRole"', plan_policy)

    def test_automatic_terraform_refuses_delete_and_replacement_plans(self) -> None:
        script = (REPOSITORY / "scripts/terraform-apply-safe.sh").read_text()
        self.assertIn('source "${repository_root}/scripts/_terraform-destroy-allow.sh"', script)
        self.assertIn("assess_destroys", script)
        self.assertIn("automatic apply refused", script)

    def test_pull_request_plan_never_applies_and_refuses_destructive_changes(self) -> None:
        script = (REPOSITORY / "scripts/terraform-plan-safe.sh").read_text()
        self.assertNotIn('terraform -chdir="${root_path}" apply', script)
        self.assertIn('-lock=false', script)
        self.assertIn('source "${repository_root}/scripts/_terraform-destroy-allow.sh"', script)
        self.assertIn("pull request plan refused", script)
        self.assertIn("result=destructive", script)

    def test_destroy_allow_list_covers_only_types_the_deploy_role_may_delete(self) -> None:
        library = (REPOSITORY / "scripts/_terraform-destroy-allow.sh").read_text()
        terraform = (REPOSITORY / "infra/terraform-github/main.tf").read_text()
        self.assertIn('index("delete")', library)
        self.assertIn("destroy-allowed.txt", library)
        listed_types = library.split("DESTROY_DELETABLE_TYPES=(", 1)[1].split(")", 1)[0].split()
        delete_action_for_type = {
            "aws_apigatewayv2_integration": '"apigateway:DELETE"',
            "aws_apigatewayv2_route": '"apigateway:DELETE"',
            "aws_cloudwatch_event_rule": '"events:DeleteRule"',
            "aws_cloudwatch_event_target": '"events:RemoveTargets"',
            "aws_cloudwatch_log_group": '"logs:DeleteLogGroup"',
            "aws_cloudwatch_metric_alarm": '"cloudwatch:DeleteAlarms"',
            "aws_codebuild_project": '"codebuild:DeleteProject"',
            "aws_iam_role": '"iam:DeleteRole"',
            "aws_iam_role_policy": '"iam:DeleteRolePolicy"',
            "aws_iam_role_policy_attachment": '"iam:DetachRolePolicy"',
            "aws_lambda_permission": '"lambda:RemovePermission"',
            "aws_sfn_state_machine": '"states:DeleteStateMachine"',
            "aws_sns_topic_subscription": '"sns:Unsubscribe"',
            "aws_s3_object": '"s3:DeleteObject"',
        }
        self.assertEqual(sorted(listed_types), sorted(delete_action_for_type))
        for action in set(delete_action_for_type.values()):
            self.assertIn(action, terraform)
        for never_granted in (
            '"ec2:TerminateInstances"', '"ec2:DeleteVolume"', '"s3:DeleteBucket"', '"dynamodb:DeleteTable"',
            '"iam:DeleteOpenIDConnectProvider"', '"cloudfront:DeleteDistribution"', '"lambda:DeleteFunction"',
            '"lambda:DeleteFunctionUrlConfig"', '"budgets:DeleteBudget"', '"sns:DeleteTopic"',
            '"acm:DeleteCertificate"', '"cloudfront:DeleteResponseHeadersPolicy"',
        ):
            self.assertNotIn(never_granted, terraform)

    def test_manual_root_verification_requires_an_empty_read_only_plan(self) -> None:
        script = (REPOSITORY / "scripts/terraform-verify-applied.sh").read_text()
        self.assertNotIn('terraform -chdir="${root_path}" apply', script)
        self.assertIn('-lock=false', script)
        self.assertIn('actions != ["no-op"]', script)
        self.assertIn("pending-manual-apply", script)

        workflow = (REPOSITORY / ".github/workflows/deploy-production.yml").read_text()
        manual_job = workflow.split("  manual-review:", 1)[1].split("\n  identity:", 1)[0]
        self.assertIn("environment: production-plan", manual_job)
        self.assertIn("role-to-assume: ${{ vars.AWS_PLAN_ROLE_ARN }}", manual_job)
        self.assertNotIn("AWS_DEPLOY_ROLE_ARN", manual_job)
        self.assertIn("manual_unverified", manual_job)
        self.assertNotIn("run: jq -r", manual_job)
        self.assertIn("ref: main", manual_job)
        self.assertNotIn("ref: ${{ github.event.workflow_run.head_sha }}", manual_job)
        self.assertIn('git rev-parse HEAD)', manual_job)

    def test_github_identities_are_applied_only_by_the_gated_identity_job(self) -> None:
        workflow = (REPOSITORY / ".github/workflows/deploy-production.yml").read_text()
        identity_job = workflow.split("\n  identity:\n", 1)[1].split("\n  infrastructure:", 1)[0]
        self.assertIn("needs.plan.result == 'success'", identity_job)
        self.assertIn("uses: ./.github/workflows/deploy-identity.yml", identity_job)
        self.assertIn("tested_sha: ${{ github.event.workflow_run.head_sha }}", identity_job)
        self.assertNotIn("actions/checkout", identity_job)

        identity_workflow = (REPOSITORY / ".github/workflows/deploy-identity.yml").read_text()
        self.assertIn("environment: production-identity", identity_workflow)
        self.assertIn("role-to-assume: ${{ vars.AWS_IDENTITY_ROLE_ARN }}", identity_workflow)
        self.assertIn("scripts/terraform-apply-safe.sh infra/terraform-github", identity_workflow)
        self.assertIn("ref: main", identity_workflow)
        self.assertNotIn("github.event.workflow_run", identity_workflow)
        self.assertIn('git rev-parse HEAD)', identity_workflow)
        for forbidden in ("AWS_DEPLOY_ROLE_ARN", "AWS_PLAN_ROLE_ARN"):
            self.assertNotIn(forbidden, identity_workflow)
        after_identity = workflow.split("\n  infrastructure:", 1)[1]
        self.assertNotIn("infra/terraform-github", after_identity)
        self.assertIn("needs: [plan, identity-admin, identity]", after_identity)

        admin = (REPOSITORY / "infra/terraform-identity-admin/main.tf").read_text()
        self.assertIn("environment:production-identity", admin)
        # The one delete: old versions of its managed policies, never the one in use.
        self.assertEqual(re.findall(r'"iam:Delete\w*"', admin), ['"iam:DeletePolicyVersion"'])
        self.assertIn("NeverTouchItself", admin)
        self.assertIn("NeverTouchTheAnchor", admin)
        github = (REPOSITORY / "infra/terraform-github/main.tf").read_text()
        self.assertIn("NeverMutateTheIdentityAdmin", github)
        self.assertIn(":role/anchor/*", github)

    def test_identity_admin_is_applied_only_by_the_gated_anchor_job(self) -> None:
        workflow = (REPOSITORY / ".github/workflows/deploy-production.yml").read_text()
        job = workflow.split("\n  identity-admin:\n", 1)[1].split("\n  identity:", 1)[0]
        self.assertIn("if: needs.plan.result == 'success' && needs.plan.outputs.identity_admin == 'true'", job)
        self.assertIn("uses: ./.github/workflows/deploy-identity-admin.yml", job)
        self.assertNotIn("actions/checkout", job)
        for name in ("infrastructure", "lambdas", "web"):
            later = workflow.split(f"\n  {name}:\n", 1)[1].split("\n\n", 1)[0]
            self.assertIn("needs.identity-admin.result == 'success'", later)

        anchor_workflow = (REPOSITORY / ".github/workflows/deploy-identity-admin.yml").read_text()
        self.assertIn("environment: production-identity-admin", anchor_workflow)
        self.assertIn("role-to-assume: ${{ vars.AWS_IDENTITY_ANCHOR_ROLE_ARN }}", anchor_workflow)
        self.assertIn("scripts/terraform-apply-safe.sh infra/terraform-identity-admin", anchor_workflow)
        self.assertIn("ref: main", anchor_workflow)
        self.assertIn('git rev-parse HEAD)', anchor_workflow)
        for forbidden in ("AWS_DEPLOY_ROLE_ARN", "AWS_PLAN_ROLE_ARN", "AWS_IDENTITY_ROLE_ARN", "github.event.workflow_run"):
            self.assertNotIn(forbidden, anchor_workflow)

        anchor = (REPOSITORY / "infra/terraform-identity-admin/anchor.tf").read_text()
        self.assertIn("environment:production-identity-admin", anchor)
        self.assertIn('path                 = "/anchor/"', anchor)
        self.assertIn("NeverChangeItself", anchor)
        hand_only = (REPOSITORY / "infra/terraform-identity-admin/hand-apply-only.txt").read_text().split()
        for address in ("aws_iam_role.identity_anchor", "aws_iam_role_policy.identity_anchor"):
            self.assertIn(address, hand_only)
        apply = (REPOSITORY / "scripts/terraform-apply-safe.sh").read_text()
        self.assertIn("hand-apply-only.txt", apply)

    def test_pull_request_comments_only_update_the_actions_bot_own_marker(self) -> None:
        script = (REPOSITORY / "scripts/upsert-pr-comment.sh").read_text()
        self.assertIn('user.login == "github-actions[bot]"', script)
        self.assertIn("contains($marker)", script)
        self.assertIn("issues/comments/${comment_id}", script)

    def test_password_authentication_flags_come_from_repository_variables(self) -> None:
        expected_flags = (
            # Unset, a variable is an empty string, which a bool cannot be.
            "TF_VAR_password_login_enabled: ${{ vars.PASSWORD_LOGIN_ENABLED || 'true' }}",
            "TF_VAR_password_registration_enabled: ${{ vars.PASSWORD_REGISTRATION_ENABLED || 'false' }}",
        )
        for workflow_name in ("deploy-infrastructure.yml", "terraform-plan.yml"):
            workflow = (REPOSITORY / ".github/workflows" / workflow_name).read_text()
            for flag in expected_flags:
                self.assertIn(flag, workflow)

    def test_email_adapter_configuration_comes_from_repository_variables(self) -> None:
        expected_variables = (
            "TF_VAR_email_delivery_provider: ${{ vars.EMAIL_DELIVERY_PROVIDER || (vars.RESEND_EMAIL_FROM && 'ses') || 'none' }}",
            "TF_VAR_resend_api_key_parameter: ${{ vars.RESEND_API_KEY_PARAMETER || '/spawnpoint/email/resend-api-key' }}",
            "TF_VAR_email_from: ${{ vars.RESEND_EMAIL_FROM }}",
            "TF_VAR_email_reply_to: ${{ vars.RESEND_EMAIL_REPLY_TO }}",
        )
        for workflow_name in ("deploy-infrastructure.yml", "terraform-plan.yml"):
            workflow = (REPOSITORY / ".github/workflows" / workflow_name).read_text()
            for variable in expected_variables:
                self.assertIn(variable, workflow)

    def test_no_installation_value_is_committed(self) -> None:
        # A fork deploys into its own account: these come from the repository it runs in.
        for workflow_name in ("deploy-infrastructure.yml", "terraform-plan.yml"):
            workflow = (REPOSITORY / ".github/workflows" / workflow_name).read_text()
            self.assertIn("TF_VAR_repository_url: ${{ github.server_url }}/${{ github.repository }}.git", workflow)
            self.assertIn("SPAWNPOINT_ANOMALY_DETECTION: ${{ vars.SPAWNPOINT_ANOMALY_DETECTION }}", workflow)
        for workflow_name in ("deploy-identity.yml", "terraform-plan.yml", "deploy-production.yml"):
            workflow = (REPOSITORY / ".github/workflows" / workflow_name).read_text()
            self.assertIn("TF_VAR_github_subjects: ${{ vars.CONFIG_REPOSITORY_SUBJECTS || '[]' }}", workflow)
        for script_name in ("terraform-apply-safe.sh", "terraform-plan-safe.sh", "terraform-verify-applied.sh"):
            script = (REPOSITORY / "scripts" / script_name).read_text()
            self.assertIn('decide_github_subject "${root}"', script)
        tracked = subprocess.run(["git", "ls-files", "infra"], cwd=REPOSITORY, check=True, text=True, capture_output=True).stdout.splitlines()
        self.assertEqual([path for path in tracked if path.endswith("/backend.hcl")], [])

    def test_fleet_cutover_configuration_comes_from_repository_variables(self) -> None:
        common_variables = (
            "TF_VAR_placement: ${{ vars.SPAWNPOINT_PLACEMENT || 'single' }}",
            "TF_VAR_launch: ${{ vars.SPAWNPOINT_LAUNCH || 'disabled' }}",
            "TF_VAR_headroom_mib: ${{ vars.SPAWNPOINT_FLEET_HEADROOM_MIB || '0' }}",
        )
        plan = (REPOSITORY / ".github/workflows/terraform-plan.yml").read_text()
        deploy = (REPOSITORY / ".github/workflows/deploy-infrastructure.yml").read_text()
        for variable in common_variables:
            self.assertIn(variable, plan)
            self.assertIn(variable, deploy)
        sweep = "TF_VAR_release_sweep_dry_run: ${{ vars.SPAWNPOINT_RELEASE_SWEEP_DRY_RUN || 'true' }}"
        self.assertIn(sweep, plan)
        self.assertIn(sweep, deploy)
        layout = "TF_VAR_release_storage_layout: ${{ vars.SPAWNPOINT_RELEASE_STORAGE_LAYOUT || 'legacy' }}"
        self.assertIn(layout, plan)
        self.assertIn(layout, deploy)
        self.assertIn("TF_VAR_app_commit: ${{ github.event.pull_request.head.sha }}", plan)
        self.assertIn("TF_VAR_app_commit: ${{ inputs.ref }}", deploy)
        self.assertIn("if: env.TF_VAR_launch == 'enabled'", deploy)
        self.assertIn("run: scripts/check-fleet-readiness.sh", deploy)


if __name__ == "__main__":
    unittest.main()
