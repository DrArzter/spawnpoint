import type { FlagsView, SpawnpointApi } from "../contract";
import { request } from "./request";
import { t } from "../../i18n";

// The owner's feature switches on the Settings page (ADR-0127).
export const flagsApi = {
  loadFlags(): Promise<FlagsView> {
    return request<FlagsView>("/flags", {
      failure: t("settings.featuresCouldNotLoad"),
      valid: (view) => Array.isArray(view.capabilities) && Array.isArray(view.changes),
    });
  },

  async saveFlags(off: readonly string[]): Promise<readonly string[]> {
    const body = await request<{ off: readonly string[] }>("/flags", { method: "PUT", body: { off }, failure: t("settings.featuresCouldNotSave") });
    return body.off;
  },

  // GET /session answers the capabilities as the flags leave them, so a Refresh shows a switch without a reload.
  async loadCapabilities(): Promise<readonly string[] | null> {
    const body = await request<{ capabilities?: readonly string[] }>("/session", { renew: false, failure: t("signin.spawnpointSessionExpired") });
    return Array.isArray(body.capabilities) ? body.capabilities : null;
  },
} satisfies Partial<SpawnpointApi>;
