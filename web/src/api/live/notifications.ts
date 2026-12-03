import type { Inbox, MarkRead, SpawnpointApi } from "../contract";
import { request } from "./request";
import { t } from "../../i18n";

export const notificationsApi = {
  async loadInbox(): Promise<Inbox> {
    return request<Inbox>("/me/notifications", { failure: t("inbox.couldNotLoad") });
  },

  async markInboxRead(body: MarkRead): Promise<void> {
    await request<{ marked: number }>("/me/notifications/read", { method: "POST", body, failure: t("inbox.couldNotMark") });
  },
} satisfies Partial<SpawnpointApi>;
