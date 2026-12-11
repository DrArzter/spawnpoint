import type { Spend, SpawnpointApi } from "../contract";
import { request } from "./request";
import { t } from "../../i18n";

export const spendApi = {
  loadSpend(): Promise<Spend> {
    return request<Spend>("/spend", {
      failure: t("spend.couldNotLoad"),
      refusals: { forbidden: t("spend.roleCannotRead") },
      valid: (spend) => typeof spend.monthToDate === "number" && Array.isArray(spend.thisMonthDaily),
    });
  },
} satisfies Partial<SpawnpointApi>;
