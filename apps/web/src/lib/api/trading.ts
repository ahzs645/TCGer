import { makeTradingApi } from "@tcg/client-runtime/api/trading";
import { sessionTransport as transport } from "./transport";

export {
  type TradeResponse,
  type TradeMatchResponse,
} from "@tcg/client-runtime/api/trading";
export const {
  getTrades,
  getTrade,
  createTrade,
  acceptTrade,
  declineTrade,
  deleteTrade,
  getTradeMatches,
} = makeTradingApi(transport);
