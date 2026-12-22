# infra/terraform-guardrails: budget and alerts

This root owns the alert topic `spawnpoint-alert` with its email subscription, the monthly budget, and cost anomaly
detection ([ADR-0015](../../docs/adr/0015-observability-and-alerting.md)). It applies before anything that can spend
([order](../../docs/README.md#infrastructure)).

- **Budget.** `monthly_budget_usd` (default 20, minimum 5). Two notifications go to the topic: forecast over 100% and
  actual over 100%.
- **Only Spawnpoint's costs, when the account is shared.** With `budget_counts_only_spawnpoint` (repository variable
  `SPAWNPOINT_BUDGET_COUNTS_ONLY_SPAWNPOINT`), the budget counts only costs tagged `Project=spawnpoint`; the
  `Project` tag must be an active cost allocation tag. Off by default, because in an account of its own every cost is
  Spawnpoint's. Turn it on only when another budget watches the account total, so no cost goes unwatched.
- **`include_credit = false`.** The budget measures cost before credits. With credits counted, a runaway on a
  Free Plan account would show as zero and never alert ([docs/aws-account-checklist.md](../../docs/aws-account-checklist.md)).
- **One manual step.** AWS emails a confirmation link to `alert_email`. Until someone opens it, no alert is delivered
  by email.
- **Anomaly detection may come later.** It needs Cost Explorer, which a new account does not have for up to a day. In
  CI, `scripts/_anomaly-detection.sh` sets `enable_anomaly_detection`: the `SPAWNPOINT_ANOMALY_DETECTION` repository
  variable when set; otherwise on when the monitor is already in state or Cost Explorer answers.
- **The workload boundary, in an install only.** Every workload role names the policy
  `spawnpoint-workload-boundary`. In production the identity root ([terraform-github](../terraform-github/)) owns it.
  An install from CloudShell has no identity root, so `scripts/install.sh` sets `create_workload_boundary` and this
  root creates the same policy from the shared module [`modules/workload-boundary`](../modules/workload-boundary/).
  Never set it where the identity root is applied: the two would fight over one policy.
