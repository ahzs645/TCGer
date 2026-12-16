// @tcger-feature {"id":"pricing.provenance","platform":"web","status":"partial","modes":["server","local"],"limitation":"Tracked quote APIs retain source/provenance and package snapshots; a dedicated native-style original-quote, FX and match-confidence inspection view is absent."}
import { makePricingApi } from "@tcg/client-runtime/api/pricing";
import { sessionTransport as transport } from "./transport";
import { packageTrackedPrices } from "../pricing/package-prices";

export {
  type PriceAlertResponse,
  type TransactionResponse,
  type FinanceSummary,
  type FinanceSummaryByCurrency,
  type RealizedPerformance,
  type ShopConnectionResponse,
  type PriceResult,
  type PriceAnalyticsMovers,
  type TrackedPriceItem,
  type TrackedPricesResponse,
  type PriceSource,
  type PriceSourcesResponse,
} from "@tcg/client-runtime/api/pricing";
export const {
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
} = makePricingApi(transport, packageTrackedPrices);
