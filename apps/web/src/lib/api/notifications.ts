import { makeNotificationsApi } from "@tcg/client-runtime/api/notifications";
import { sessionTransport as transport } from "./transport";

export const {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} = makeNotificationsApi(transport);
