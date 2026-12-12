import { makeScanSessionsApi } from "@tcg/client-runtime/api/scan-sessions";
import { sessionTransport as transport } from "./transport";

export {
  type SharedScanSession,
  type SharedScanItem,
} from "@tcg/client-runtime/api/scan-sessions";
export const {
  createSharedScanSession,
  getSharedScanItems,
  addSharedScanItem,
  updateSharedScanItem,
  removeSharedScanItem,
  clearSharedScanItems,
  commitSharedScanSession,
} = makeScanSessionsApi(transport);
