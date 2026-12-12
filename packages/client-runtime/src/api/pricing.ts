import type { ApiTransport } from "../transport";
import type {
  PriceAlertResponse,
  TransactionResponse,
  FinanceSummary,
  FinanceSummaryByCurrency,
  RealizedPerformance,
  ShopConnectionResponse,
  CreatePriceAlertInput,
  UpdatePriceAlertInput,
  CreateTransactionInput,
  UpdateTransactionInput,
  CreateShopConnectionInput,
  PriceResult,
  PriceAnalyticsMovers,
  TrackedPriceItem,
  TrackedPricesResponse,
  PriceSource,
  PriceSourcesResponse,
} from "@tcg/api-types";
export type {
  PriceAlertResponse,
  TransactionResponse,
  FinanceSummary,
  FinanceSummaryByCurrency,
  RealizedPerformance,
  ShopConnectionResponse,
  PriceResult,
  PriceAnalyticsMovers,
  TrackedPriceItem,
  TrackedPricesResponse,
  PriceSource,
  PriceSourcesResponse,
};

export function makePricingApi(
  { baseUrl, request: requestHttp }: ApiTransport,
  packageTrackedPrices?: (items: TrackedPriceItem[]) => Promise<{
    remaining: TrackedPriceItem[];
    response?: TrackedPricesResponse;
  }>,
) {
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

  // Price Alerts
  async function getAlerts(token: string): Promise<PriceAlertResponse[]> {
    return authFetch(`${baseUrl}/alerts`, token);
  }

  async function createAlert(
    token: string,
    input: CreatePriceAlertInput,
  ): Promise<PriceAlertResponse> {
    return authFetch(`${baseUrl}/alerts`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateAlert(
    token: string,
    alertId: string,
    input: UpdatePriceAlertInput,
  ) {
    return authFetch(`${baseUrl}/alerts/${alertId}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function deleteAlert(token: string, alertId: string): Promise<void> {
    await authFetch(`${baseUrl}/alerts/${alertId}`, token, {
      method: "DELETE",
    });
  }

  // Transactions / Finance
  async function getTransactions(
    token: string,
    collectionEntryId?: string,
  ): Promise<TransactionResponse[]> {
    const params = new URLSearchParams();
    if (collectionEntryId) params.set("collectionEntryId", collectionEntryId);
    const query = params.size ? `?${params.toString()}` : "";
    return authFetch(`${baseUrl}/finance/transactions${query}`, token);
  }

  async function createTransaction(
    token: string,
    input: CreateTransactionInput,
  ): Promise<TransactionResponse> {
    return authFetch(`${baseUrl}/finance/transactions`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateTransaction(
    token: string,
    id: string,
    input: UpdateTransactionInput,
  ): Promise<TransactionResponse> {
    return authFetch(`${baseUrl}/finance/transactions/${id}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function deleteTransaction(token: string, id: string): Promise<void> {
    await authFetch(`${baseUrl}/finance/transactions/${id}`, token, {
      method: "DELETE",
    });
  }

  async function getFinanceSummary(token: string): Promise<FinanceSummary> {
    return authFetch(`${baseUrl}/finance/summary`, token);
  }

  async function getFinanceSummaryByCurrency(
    token: string,
  ): Promise<FinanceSummaryByCurrency> {
    return authFetch(`${baseUrl}/finance/summary/by-currency`, token);
  }

  async function getRealizedPerformance(
    token: string,
    periodDays?: number,
  ): Promise<RealizedPerformance> {
    const query = periodDays ? `?periodDays=${periodDays}` : "";
    return authFetch(`${baseUrl}/finance/realized-performance${query}`, token);
  }

  // Shop Connections
  async function getShopConnections(
    token: string,
  ): Promise<ShopConnectionResponse[]> {
    return authFetch(`${baseUrl}/shops/connections`, token);
  }

  async function createShopConnection(
    token: string,
    input: CreateShopConnectionInput,
  ) {
    return authFetch(`${baseUrl}/shops/connections`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function deleteShopConnection(
    token: string,
    id: string,
  ): Promise<void> {
    await authFetch(`${baseUrl}/shops/connections/${id}`, token, {
      method: "DELETE",
    });
  }

  async function syncShopStock(token: string, connectionId: string) {
    return authFetch(`${baseUrl}/shops/sync/${connectionId}`, token, {
      method: "POST",
    });
  }

  // Prices
  async function getCardPrices(
    token: string,
    tcg: string,
    cardId: string,
    finishCode?: string,
    source: PriceSource = "automatic",
    compare = false,
  ): Promise<PriceResult[]> {
    const params = new URLSearchParams();
    if (finishCode) params.set("finish", finishCode);
    params.set("source", source);
    if (compare) params.set("compare", "true");
    const query = params.size ? `?${params.toString()}` : "";
    return authFetch(
      `${baseUrl}/prices/${encodeURIComponent(tcg)}/${encodeURIComponent(cardId)}${query}`,
      token,
    );
  }

  async function getTrackedCardPrices(
    token: string,
    items: TrackedPriceItem[],
    force = false,
    source: PriceSource = "automatic",
  ): Promise<TrackedPricesResponse> {
    const packages =
      source === "automatic" && packageTrackedPrices
        ? await packageTrackedPrices(items)
        : { remaining: items, response: undefined };
    items = packages.remaining;
    const responses: TrackedPricesResponse[] = packages.response
      ? [packages.response]
      : [];
    for (let index = 0; index < items.length; index += 100) {
      responses.push(
        await authFetch(`${baseUrl}/prices/tracked`, token, {
          method: "POST",
          body: JSON.stringify({
            items: items.slice(index, index + 100),
            force,
            source,
          }),
        }),
      );
    }
    if (responses.length === 0) {
      const now = new Date().toISOString();
      return {
        prices: [],
        refreshedAt: now,
        refreshAfter: now,
        health: {
          status: "healthy",
          total: 0,
          priced: 0,
          fresh: 0,
          stale: 0,
          missing: 0,
          failed: 0,
          lowConfidence: 0,
          coverage: 100,
          freshnessHours: 48,
          message: "No cards were requested.",
        },
      };
    }
    const prices = responses.flatMap((response) => response.prices);
    const total = responses.reduce(
      (sum, response) => sum + response.health.total,
      0,
    );
    const sum = (
      field:
        "priced" | "fresh" | "stale" | "missing" | "failed" | "lowConfidence",
    ) =>
      responses.reduce((value, response) => value + response.health[field], 0);
    const fresh = sum("fresh");
    const lowConfidence = sum("lowConfidence");
    const coverage = total ? Math.round((fresh / total) * 10_000) / 100 : 100;
    const healthStatus =
      coverage >= 90 && lowConfidence === 0
        ? "healthy"
        : coverage >= 70
          ? "degraded"
          : "unsafe";
    return {
      prices,
      refreshedAt: responses[responses.length - 1].refreshedAt,
      refreshAfter: responses.reduce(
        (earliest, response) =>
          response.refreshAfter < earliest ? response.refreshAfter : earliest,
        responses[0].refreshAfter,
      ),
      health: {
        status: healthStatus,
        total,
        priced: sum("priced"),
        fresh,
        stale: sum("stale"),
        missing: sum("missing"),
        failed: sum("failed"),
        lowConfidence,
        coverage,
        freshnessHours: Math.max(
          ...responses.map((response) => response.health.freshnessHours),
        ),
        message:
          healthStatus === "healthy"
            ? `${fresh} of ${total} cards have fresh, trusted quotes.`
            : `${fresh} of ${total} cards have fresh quotes; ${sum("missing")} are missing and ${lowConfidence} are low-confidence.`,
      },
    };
  }

  async function getPriceSources(token: string): Promise<PriceSourcesResponse> {
    return authFetch(`${baseUrl}/prices/sources`, token);
  }

  async function getPriceMovers(
    token: string,
    tcg?: string,
    period = 7,
  ): Promise<PriceAnalyticsMovers> {
    const params = new URLSearchParams();
    if (tcg) params.set("tcg", tcg);
    params.set("period", String(period));
    return authFetch(`${baseUrl}/prices/analytics/movers?${params}`, token);
  }

  /** Records finance and optional removal of the exact owned copies atomically. */
  async function recordInventorySale(
    token: string,
    input: import("@tcg/api-types").InventorySaleInput,
  ): Promise<import("@tcg/api-types").InventorySaleReceipt> {
    return authFetch(`${baseUrl}/finance/sales`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }
  return {
    getAlerts,
    createAlert,
    updateAlert,
    deleteAlert,
    getTransactions,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    getFinanceSummary,
    getFinanceSummaryByCurrency,
    getRealizedPerformance,
    getShopConnections,
    createShopConnection,
    deleteShopConnection,
    syncShopStock,
    getCardPrices,
    getTrackedCardPrices,
    getPriceSources,
    getPriceMovers,
    recordInventorySale,
  };
}
