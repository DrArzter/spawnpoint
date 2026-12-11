# ADR-0124 — The root Home shows this month's spend to holders of `cost.read`

- Status: Accepted
- Date: 2026-12-11
- Milestone: M6
- Builds on: [ADR-0095](0095-every-route-declares-its-tool-once.md) (a route declares its tool),
  [ADR-0107](0107-feature-flags-in-parameter-store.md) (capabilities and their flags)

## Context

The monthly budget (`infra/terraform-guardrails`) mails the owner when spend nears its limit. Nothing in the panel shows
what the account has spent, so the owner leaves it to see a number the panel's own choices (a warm host, a fleet world)
move. Spend belongs to the whole AWS account, not to a game or a world. It is a commercial fact, and which resources
cost what says how the deployment is built.

## Decision

The root Home gets a card, **This month**: spend so far, the month-end forecast, last month, the budget's limit, a
running total by day for this month against last month, and the services that cost most. It shows for an identity that
holds a new permission, `cost.read` ("See spend"), in the group Deployment. Only the Owner role holds it; any other role
or a direct grant may be given it. It is not part of `metrics.read`, which is a world fact, and not of `access.manage`,
which decides who may use the panel.

`GET /spend` (capability `spend`, tool `get_spend`, a read offered to MCP) answers with the shape in
`contract/spend.ts`. Amounts are in the account's currency, before credits and refunds, as the budget counts them.

- **Data.** Cost Explorer `GetCostAndUsage`, daily, unblended cost, grouped by service, from the start of last month to
  the end of today: one request covers both months. `GetCostForecast` for the rest of the month, asked only before the
  last day (AWS refuses a period shorter than a day); no forecast, whatever the reason, is `null`. The budget's limit from
  Budgets `DescribeBudget`, by the name in `SPEND_BUDGET_NAME`; `null` when it is unset or the budget does not exist.
  Cost Explorer and Budgets answer from `us-east-1`, so their clients are built there.
- **Shape.** The port is `SpendSource` (`control-plane/spend.ts`), the adapter `aws-cost-explorer-spend.ts`. The shaping
  (running totals, the five largest services and the sum of the rest, rounding in cents) is pure and tested without AWS.
- **Cache.** Cost Explorer bills each request (USD 0.01 at the time of writing), so each warm Lambda container keeps a
  read for six hours; requests during a read share it. A read has two paid requests (usage and forecast), so a container
  costs about USD 0.08 a day at most. A failed read keeps the last good figures and waits a minute before the next try;
  with none, the answer is 503 `spend_unavailable`.
- **Limits.** AWS reports spend up to a day late and the figures are estimates. `asOf` names the newest day AWS has
  settled and `fetchedAt` when the API read it; the card says so in a tooltip. The forecast is AWS's own, needs weeks of
  history, and is `null` for a new account.
- **Access.** The API Lambda may call `ce:GetCostAndUsage` and `ce:GetCostForecast` (Cost Explorer has no resource-level
  permissions) and `budgets:ViewBudget` on the one budget.

## Consequences

- A role with `cost.read` sees the account's spend by service, which includes services other than Spawnpoint's. Grant it
  as the Owner would grant any account-wide fact.
- The six-hour cache means a change in spend can take up to six hours, plus AWS's own delay, to show.
- The budget's name is a Terraform variable of the access API (`spend_budget_name`), defaulting to the guardrails'
  name; the two stacks do not share state, so a rename must change both.
