import type { ApiTransport } from "../transport";
import type { UserPreferences } from "@tcg/api-types";
export type { UserPreferences } from "@tcg/api-types";

export function makeUserPreferencesApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function getUserPreferences(token: string): Promise<UserPreferences> {
    const response = await requestHttp(`${baseUrl}/users/me/preferences`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error("Failed to load user preferences");
    }

    return response.json();
  }

  async function updateUserPreferences(
    data: Partial<UserPreferences>,
    token: string,
  ): Promise<UserPreferences> {
    const response = await requestHttp(`${baseUrl}/users/me/preferences`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update user preferences");
    }

    return response.json();
  }
  return { getUserPreferences, updateUserPreferences };
}
