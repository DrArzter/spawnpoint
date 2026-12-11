import { permissionRoute, type Route } from "./routing.ts";
import { deployedSpend } from "./spend-wiring.ts";

export const spendRoutes: Readonly<Record<string, Route>> = {
  "GET /spend": permissionRoute("cost.read", () => deployedSpend.spend(), {
    name: "get_spend", title: "Get this month's spend", effect: "read", mcp: true,
    description: "Read this month's AWS spend for the account: the total so far, the month-end forecast, last month, the budget, the running total by day and the services that cost most. Figures can be up to a day late and are estimates.",
  }),
};
