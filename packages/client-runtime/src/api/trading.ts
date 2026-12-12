import type { ApiTransport } from "../transport";
import type {
  TradeResponse,
  TradeMatchResponse,
  CreateTradeInput,
} from "@tcg/api-types";
export type { TradeResponse, TradeMatchResponse };

export function makeTradingApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function authFetch(
    url: string,
    token: string,
    options: RequestInit = {},
  ) {
    const res = await requestHttp(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Request failed");
    }
    return res.status === 204 ? null : res.json();
  }

  async function getTrades(token: string): Promise<TradeResponse[]> {
    return authFetch(`${baseUrl}/trades`, token);
  }

  async function getTrade(
    token: string,
    tradeId: string,
  ): Promise<TradeResponse> {
    return authFetch(`${baseUrl}/trades/${tradeId}`, token);
  }

  async function createTrade(
    token: string,
    input: CreateTradeInput,
  ): Promise<TradeResponse> {
    return authFetch(`${baseUrl}/trades`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function acceptTrade(
    token: string,
    tradeId: string,
  ): Promise<TradeResponse> {
    return authFetch(`${baseUrl}/trades/${tradeId}/accept`, token, {
      method: "PATCH",
    });
  }

  async function declineTrade(
    token: string,
    tradeId: string,
  ): Promise<TradeResponse> {
    return authFetch(`${baseUrl}/trades/${tradeId}/decline`, token, {
      method: "PATCH",
    });
  }

  async function deleteTrade(token: string, tradeId: string): Promise<void> {
    await authFetch(`${baseUrl}/trades/${tradeId}`, token, {
      method: "DELETE",
    });
  }

  async function getTradeMatches(token: string): Promise<TradeMatchResponse[]> {
    return authFetch(`${baseUrl}/trades/matches`, token);
  }
  return {
    getTrades,
    getTrade,
    createTrade,
    acceptTrade,
    declineTrade,
    deleteTrade,
    getTradeMatches,
  };
}
