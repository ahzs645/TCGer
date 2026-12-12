import { makeAnalyticsApi } from "@tcg/client-runtime/api/analytics";
import { sessionTransport as transport } from "./transport";

export {
  type CollectionValueHistory,
  type CollectionValueBreakdown,
  type CollectionDistribution,
  type CollectionDuplicates,
  ANALYTICS_PERIODS,
  type AnalyticsPeriod,
} from "@tcg/client-runtime/api/analytics";
export const {
  getCollectionValueHistory,
  getCollectionValueBreakdown,
  getCollectionDistribution,
  getCollectionDuplicates,
} = makeAnalyticsApi(transport);
