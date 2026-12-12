import type { ApiTransport } from "../transport";
import type {
  AppSettings,
  AdminAppSettings,
  UpdateSettingsInput,
} from "@tcg/api-types";
export type {
  AppSettings,
  AdminAppSettings,
  UpdateSettingsInput,
} from "@tcg/api-types";
export type SourceKey = "scryfall" | "yugioh" | "pokemon" | "tcgdex";
export interface SourceDefaults {
  [key: string]: { url: string; label: string };
}
export interface TestSourceResult {
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export function makeSettingsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function getSettings(token?: string | null): Promise<AppSettings> {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await requestHttp(`${baseUrl}/settings`, {
      headers,
      credentials: "include",
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch settings");
    }

    return response.json();
  }

  async function getAdminSettings(token: string): Promise<AdminAppSettings> {
    const response = await requestHttp(`${baseUrl}/settings`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      throw new Error("Failed to fetch admin settings");
    }

    return response.json();
  }

  async function updateSettings(
    data: UpdateSettingsInput,
    token: string,
  ): Promise<AppSettings> {
    const response = await requestHttp(`${baseUrl}/settings`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update settings");
    }

    return response.json();
  }

  async function getSourceDefaults(token: string): Promise<SourceDefaults> {
    const response = await requestHttp(`${baseUrl}/settings/source-defaults`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      throw new Error("Failed to fetch source defaults");
    }

    return response.json();
  }

  async function testSource(
    source: SourceKey,
    token: string,
  ): Promise<TestSourceResult> {
    const response = await requestHttp(`${baseUrl}/settings/test-source`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ source }),
    });

    if (!response.ok) {
      throw new Error("Failed to test source");
    }

    return response.json();
  }
  return {
    getSettings,
    getAdminSettings,
    updateSettings,
    getSourceDefaults,
    testSource,
  };
}
