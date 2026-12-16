import { makeScanApi } from "@tcg/client-runtime/api/scan";
import { sessionTransport as transport } from "./transport";

export {
  type CardScanHash,
  type CardScanHashEntry,
  type CardScanHashPageResponse,
  type CardScanMatch,
  type CardScanPrinting,
  type CardScanDiagnosticCandidate,
  type CardScanTimingMetrics,
  type CardScanQualityMetrics,
  type CardScanMeta,
  type CardScanReviewTag,
  type CardScanArtworkDiagnostic,
  type CardScanAttemptDiagnostic,
  type CardScanDatasetRevision,
  type CardScanPipelineSnapshot,
  type CardScanDebugCaptureSummary,
  type CardScanResponse,
  type CardScanStats,
} from "@tcg/client-runtime/api/scan";
export const {
  scanCardImageApi,
  getCardScanHashesPageApi,
  getCardScanDebugCapturesApi,
  updateCardScanDebugCaptureApi,
  getCardScanStatsApi,
} = makeScanApi(transport);
