import type { ApiTransport } from "../transport";
export interface SharedScanSession {
  id: string;
  code: string;
  name: string;
  status: "open" | "committed" | "closed";
  defaultLanguage: string;
  binderId?: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface SharedScanItem {
  id: string;
  clientEventId: string;
  tcg: string;
  externalId: string;
  name: string;
  setCode?: string;
  setName?: string;
  rarity?: string;
  imageUrl?: string;
  price?: number;
  confidence?: number;
  condition?: string;
  language: string;
  finishCode?: string;
  finishLabel?: string;
  committedEntryId?: string;
  createdAt: string;
  updatedAt: string;
}

export function makeScanSessionsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function request<T>(
    path: string,
    token: string,
    init?: RequestInit,
  ): Promise<T> {
    const response = await requestHttp(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.message || "Scan session request failed");
    }
    return response.json();
  }

  function createSharedScanSession(token: string, defaultLanguage: string) {
    return request<SharedScanSession>("/scan-sessions", token, {
      method: "POST",
      body: JSON.stringify({ defaultLanguage }),
    });
  }

  function getSharedScanItems(token: string, sessionId: string) {
    return request<SharedScanItem[]>(
      `/scan-sessions/${encodeURIComponent(sessionId)}/items`,
      token,
    );
  }

  function addSharedScanItem(
    token: string,
    input: Omit<
      SharedScanItem,
      "id" | "createdAt" | "updatedAt" | "committedEntryId"
    > & { code: string },
  ) {
    return request<SharedScanItem>("/scan-sessions/items", token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  function updateSharedScanItem(
    token: string,
    itemId: string,
    patch: Pick<SharedScanItem, "language"> &
      Partial<Pick<SharedScanItem, "condition">> & {
        finishCode?: string | null;
        finishLabel?: string | null;
      },
  ) {
    return request<SharedScanItem>(
      `/scan-sessions/items/${encodeURIComponent(itemId)}`,
      token,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
    );
  }

  function removeSharedScanItem(token: string, itemId: string) {
    return request<{ removed: boolean }>(
      `/scan-sessions/items/${encodeURIComponent(itemId)}`,
      token,
      { method: "DELETE" },
    );
  }

  function clearSharedScanItems(token: string, sessionId: string) {
    return request<{ removed: number }>(
      `/scan-sessions/${encodeURIComponent(sessionId)}/items`,
      token,
      { method: "DELETE" },
    );
  }

  function commitSharedScanSession(
    token: string,
    sessionId: string,
    binderId: string,
    itemIds?: string[],
  ) {
    return request<{ committed: number }>(
      `/scan-sessions/${encodeURIComponent(sessionId)}/commit`,
      token,
      {
        method: "POST",
        body: JSON.stringify({ binderId, itemIds }),
      },
    );
  }
  return {
    createSharedScanSession,
    getSharedScanItems,
    addSharedScanItem,
    updateSharedScanItem,
    removeSharedScanItem,
    clearSharedScanItems,
    commitSharedScanSession,
  };
}
