import type { ApiTransport } from "../transport";
import type {
  UserProfile,
  UpdateProfileInput,
  ChangePasswordInput,
} from "@tcg/api-types";
export type {
  UserProfile,
  UpdateProfileInput,
  ChangePasswordInput,
} from "@tcg/api-types";

export function makeUserApi({ baseUrl, request: requestHttp }: ApiTransport) {
  async function getUserProfile(token: string): Promise<UserProfile> {
    const response = await requestHttp(`${baseUrl}/users/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error("Failed to load user profile");
    }

    return response.json();
  }

  async function updateUserProfile(
    data: UpdateProfileInput,
    token: string,
  ): Promise<Omit<UserProfile, "createdAt">> {
    const response = await requestHttp(`${baseUrl}/users/me`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update profile");
    }

    return response.json();
  }

  async function changePassword(
    data: ChangePasswordInput,
    token: string,
  ): Promise<{ success: boolean }> {
    const response = await requestHttp(`${baseUrl}/users/me/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to change password");
    }

    return response.json();
  }
  async function deleteAccount(password: string, token: string) {
    const response = await requestHttp(baseUrl + "/users/me", {
      method: "DELETE",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password }),
    });
    if (response.status !== 200 && response.status !== 202)
      throw new Error(
        response.status === 401
          ? "Check your current password."
          : "Account deletion failed.",
      );
  }
  return { getUserProfile, updateUserProfile, changePassword, deleteAccount };
}
