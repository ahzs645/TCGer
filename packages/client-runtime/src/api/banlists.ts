import type { ApiTransport } from "../transport";
import type {
  YugiohBanlistFormat,
  YugiohBanlistSnapshot,
  YugiohBanlistSyncResult,
} from "@tcg/api-types";

export function makeBanlistsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function json<T>(response: Response): Promise<T> {
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new Error(payload?.message ?? "Banlist request failed");
    }
    return response.json() as Promise<T>;
  }

  async function getCurrentYugiohBanlist(
    token: string,
    format: YugiohBanlistFormat = "tcg",
  ): Promise<YugiohBanlistSnapshot | null> {
    return json(
      await requestHttp(
        `${baseUrl}/banlists/current?format=${encodeURIComponent(format)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          credentials: "include",
        },
      ),
    );
  }

  async function synchronizeYugiohBanlists(
    token: string,
  ): Promise<YugiohBanlistSyncResult> {
    return json(
      await requestHttp(`${baseUrl}/banlists/sync`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
      }),
    );
  }
  return { getCurrentYugiohBanlist, synchronizeYugiohBanlists };
}
