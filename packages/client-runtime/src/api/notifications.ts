import type { ApiTransport } from "../transport";
import type { NotificationResponse } from "@tcg/api-types";

export function makeNotificationsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function notificationFetch<T>(
    path: string,
    token: string | null,
    options: RequestInit = {},
  ): Promise<T> {
    const response = await requestHttp(`${baseUrl}${path}`, {
      ...options,
      credentials: "include",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      const message =
        typeof payload === "object" &&
        payload !== null &&
        "message" in payload &&
        typeof payload.message === "string"
          ? payload.message
          : response.statusText;
      throw new Error(message || "Could not load activity.");
    }
    return response.json() as Promise<T>;
  }

  function getNotifications(
    token: string | null,
  ): Promise<NotificationResponse[]> {
    return notificationFetch("/notifications", token);
  }

  function markNotificationRead(
    token: string | null,
    notificationID: string,
  ): Promise<NotificationResponse> {
    return notificationFetch(
      `/notifications/${encodeURIComponent(notificationID)}/read`,
      token,
      {
        method: "PATCH",
      },
    );
  }

  function markAllNotificationsRead(
    token: string | null,
  ): Promise<{ success: boolean }> {
    return notificationFetch("/notifications/read-all", token, {
      method: "POST",
    });
  }
  return { getNotifications, markNotificationRead, markAllNotificationsRead };
}
