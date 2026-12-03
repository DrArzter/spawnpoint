import { identityRoute, type Route } from "./routing.ts";
import { inbox, markInboxRead } from "./notifications.ts";

export const notificationsRoutes: Readonly<Record<string, Route>> = {
  "GET /me/notifications": identityRoute((identity) => inbox(identity)),
  "POST /me/notifications/read": identityRoute((identity, event) => markInboxRead(identity, event)),
};
