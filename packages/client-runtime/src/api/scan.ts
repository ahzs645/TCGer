import type { ApiTransport } from "../transport";
import type { TcgCode } from "@tcg/api-types";
export interface CardScanHash {
  r: string;
  g: string;
  b: string;
}
export interface CardScanHashEntry {
  tcg: TcgCode;
  externalId: string;
  name: string;
  setCode: string | null;
  setName: string | null;
  rarity: string | null;
  imageUrl: string | null;
  rHash: string;
  gHash: string;
  bHash: string;
  titleRHash?: string | null;
  titleGHash?: string | null;
  titleBHash?: string | null;
  footerRHash?: string | null;
  footerGHash?: string | null;
  footerBHash?: string | null;
  hashSize: number;
}
export interface CardScanHashPageResponse {
  entries: CardScanHashEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
export interface CardScanMatch {
  externalId: string;
  tcg: TcgCode;
  name: string;
  setCode: string | null;
  setName: string | null;
  rarity: string | null;
  imageUrl: string | null;
  confidence: number;
  distance: number;
  recognitionFamilyId?: string | null;
  exactPrintingId?: string | null;
  releaseDate?: string | null;
  printings?: CardScanPrinting[];
  printingResolutionProvenance?:
    | "verified"
    | "single_printing"
    | "latest_fallback"
    | "user_selected"
    | "unresolved";
  requiresPrintingChoice?: boolean;
}
export interface CardScanPrinting {
  externalId: string;
  exactPrintingId: string;
  setCode: string | null;
  setName: string | null;
  rarity: string | null;
  imageUrl: string | null;
  releaseDate: string | null;
}
export interface CardScanDiagnosticCandidate extends CardScanMatch {
  scoreDistance: number;
  passedThreshold: boolean;
}
export interface CardScanTimingMetrics {
  preprocessMs: number;
  perspectiveCorrectionMs: number;
  qualityMs: number;
  hashMs: number;
  featureHashMs: number;
  rankingMs: number;
  artworkPrefilterMs: number | null;
  artworkRerankMs: number | null;
  ocrMs: number | null;
  totalMs: number;
}
export interface CardScanQualityMetrics {
  score: number;
  focusVariance: number;
  edgeDensity: number;
  contrast: number;
}
export interface CardScanMeta {
  /** Server-side catalog gate; rejected matches must never be auto-added. */
  catalogDecision?: {
    accepted: boolean;
    reason?: string;
    setCodeHint?: string;
    candidateSetCode?: string;
  } | null;
  quality?: CardScanQualityMetrics | null;
  thresholdUsed?: number;
  variantUsed?: string;
  variantsTried?: string[];
  perspectiveCorrected?: boolean;
  contourAreaRatio?: number;
  contourConfidence?: number | null;
  rotationAngle?: number | null;
  cropAspectRatio?: number | null;
  cropWidth?: number | null;
  cropHeight?: number | null;
  cropCandidateScore?: number | null;
  contourPoints?: Array<{ x: number; y: number }> | null;
  maskVariant?: string | null;
  rerankUsed?: boolean;
  shortlistSize?: number;
  timings?: CardScanTimingMetrics | null;
}
export type CardScanReviewTag =
  | "wrong_printing"
  | "wrong_species"
  | "bad_crop"
  | "blur"
  | "glare"
  | "multiple_cards"
  | "energy_or_trainer"
  | "no_card_present";
export interface CardScanArtworkDiagnostic {
  externalId: string;
  name: string;
  setCode: string | null;
  similarity: number;
}
export interface CardScanAttemptDiagnostic {
  variant: string;
  threshold: number;
  hashMs: number;
  featureHashMs: number;
  rankingMs: number;
  rerankUsed: boolean;
  shortlistSize: number;
  acceptedCandidates: CardScanDiagnosticCandidate[];
  rejectedNearMisses: CardScanDiagnosticCandidate[];
}
export interface CardScanDatasetRevision {
  path: string;
  version: number | null;
  total: number | null;
  sizeBytes: number;
  modifiedAt: string;
  revision: string;
}
export interface CardScanPipelineSnapshot {
  build: {
    gitSha: string | null;
    imageTag: string | null;
    backendMode: string | null;
  };
  matcher: {
    phashVersion: string;
    artworkVersion: string;
    featureHashVersion: string;
    detectorModelVersion: string | null;
    ocrModelVersion: string | null;
  };
  hashDatabase: {
    storeMode: string;
    dataset: CardScanDatasetRevision | null;
  };
  artworkDatabase: {
    dataset: CardScanDatasetRevision | null;
  };
}
export interface CardScanDebugCaptureSummary {
  id: string;
  requestedTcg?: string | null;
  captureSource?: string | null;
  sourceImagePath: string;
  sourceImageUrl: string;
  feedbackStatus: "unreviewed" | "correct" | "incorrect" | "needs_review";
  reviewTags: CardScanReviewTag[];
  notes?: string | null;
  expectedExternalId?: string | null;
  expectedName?: string | null;
  expectedTcg?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  artifactImages: {
    correctedImagePath?: string | null;
    correctedImageUrl?: string | null;
    artworkImagePath?: string | null;
    artworkImageUrl?: string | null;
    titleImagePath?: string | null;
    titleImageUrl?: string | null;
    footerImagePath?: string | null;
    footerImageUrl?: string | null;
  };
  pipeline?: CardScanPipelineSnapshot | null;
  diagnostics?: {
    timings?: CardScanTimingMetrics | null;
    attempts?: CardScanAttemptDiagnostic[];
    rejectedNearMisses?: CardScanDiagnosticCandidate[];
    artwork?: {
      prefilterApplied: boolean;
      prefilterTopMatches: CardScanArtworkDiagnostic[];
      rerankTopMatches: CardScanArtworkDiagnostic[];
    } | null;
    ocr?: {
      attempted: boolean;
      durationMs: number | null;
      candidates: Array<{ text: string; confidence: number }>;
    } | null;
    geometry?: {
      perspectiveCorrected?: boolean | null;
      contourAreaRatio?: number | null;
      contourConfidence?: number | null;
      rotationAngle?: number | null;
      cropAspectRatio?: number | null;
      cropWidth?: number | null;
      cropHeight?: number | null;
      cropCandidateScore?: number | null;
      contourPoints?: Array<{ x: number; y: number }>;
      maskVariant?: string | null;
    } | null;
  } | null;
  bestMatch: {
    externalId: string;
    name: string | null;
    tcg: TcgCode | null;
    confidence: number | null;
    distance: number | null;
  } | null;
}
export interface CardScanResponse {
  match: CardScanMatch | null;
  candidates: CardScanMatch[];
  hash: CardScanHash;
  meta?: CardScanMeta;
  debugCapture?: CardScanDebugCaptureSummary | null;
  debugCaptureError?: string | null;
}
export interface CardScanStats {
  magic: number;
  pokemon: number;
  yugioh: number;
  total: number;
  storeMode: string;
}

export function makeScanApi({ baseUrl, request: requestHttp }: ApiTransport) {
  async function handleResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => ({}));
      const message = errorPayload?.message ?? response.statusText;
      throw new Error(message || "Scan request failed");
    }

    return response.json() as Promise<T>;
  }

  async function scanCardImageApi(params: {
    file: File;
    token: string;
    tcg?: TcgCode | "all";
    setCodeHint?: string;
    scanEngine?: "phash" | "embedding";
    saveDebugCapture?: boolean;
    captureSource?: string;
    captureNotes?: string;
    signal?: AbortSignal;
  }): Promise<CardScanResponse> {
    const {
      file,
      token,
      tcg,
      setCodeHint,
      saveDebugCapture,
      captureSource,
      captureNotes,
    } = params;
    const formData = new FormData();
    formData.append("image", file);
    if (params.scanEngine) formData.append("scanEngine", params.scanEngine);
    if (saveDebugCapture) {
      formData.append("saveDebugCapture", "1");
    }
    if (captureSource) {
      formData.append("captureSource", captureSource);
    }
    if (captureNotes?.trim()) {
      formData.append("captureNotes", captureNotes.trim());
    }

    const searchParams = new URLSearchParams();
    if (tcg && tcg !== "all") {
      searchParams.set("tcg", tcg);
    }
    if (setCodeHint?.trim()) {
      searchParams.set("setCodeHint", setCodeHint.trim());
    }

    const suffix = searchParams.size ? `?${searchParams.toString()}` : "";
    const response = await requestHttp(`${baseUrl}/cards/scan${suffix}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
      credentials: "include",
      signal: params.signal,
    });

    return handleResponse<CardScanResponse>(response);
  }

  async function getCardScanHashesPageApi(params: {
    token: string;
    tcg?: TcgCode | "all";
    page?: number;
    pageSize?: number;
  }): Promise<CardScanHashPageResponse> {
    const { token, tcg, page, pageSize } = params;
    const searchParams = new URLSearchParams();

    if (tcg && tcg !== "all") {
      searchParams.set("tcg", tcg);
    }
    if (page && page > 0) {
      searchParams.set("page", String(page));
    }
    if (pageSize && pageSize > 0) {
      searchParams.set("pageSize", String(pageSize));
    }

    const suffix = searchParams.size ? `?${searchParams.toString()}` : "";
    const response = await requestHttp(
      `${baseUrl}/cards/scan/hashes${suffix}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
        cache: "no-store",
      },
    );

    return handleResponse<CardScanHashPageResponse>(response);
  }

  async function getCardScanDebugCapturesApi(params: {
    token: string;
    limit?: number;
    scope?: "mine" | "all";
  }): Promise<{ captures: CardScanDebugCaptureSummary[] }> {
    const { token, limit, scope } = params;
    const searchParams = new URLSearchParams();
    if (limit) {
      searchParams.set("limit", String(limit));
    }
    if (scope) {
      searchParams.set("scope", scope);
    }
    const suffix = searchParams.size ? `?${searchParams.toString()}` : "";

    const response = await requestHttp(
      `${baseUrl}/cards/scan/debug-captures${suffix}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
        cache: "no-store",
      },
    );

    return handleResponse<{ captures: CardScanDebugCaptureSummary[] }>(
      response,
    );
  }

  async function updateCardScanDebugCaptureApi(params: {
    captureId: string;
    token: string;
    feedbackStatus?: CardScanDebugCaptureSummary["feedbackStatus"];
    reviewTags?: CardScanReviewTag[];
    notes?: string;
    expectedExternalId?: string;
    expectedName?: string;
    expectedTcg?: TcgCode | "all";
  }): Promise<{ capture: CardScanDebugCaptureSummary }> {
    const {
      captureId,
      token,
      feedbackStatus,
      reviewTags,
      notes,
      expectedExternalId,
      expectedName,
      expectedTcg,
    } = params;

    const response = await requestHttp(
      `${baseUrl}/cards/scan/debug-captures/${captureId}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          feedbackStatus,
          reviewTags,
          notes,
          expectedExternalId,
          expectedName,
          expectedTcg: expectedTcg === "all" ? null : expectedTcg,
        }),
      },
    );

    return handleResponse<{ capture: CardScanDebugCaptureSummary }>(response);
  }

  async function getCardScanStatsApi(token: string): Promise<CardScanStats> {
    const response = await requestHttp(`${baseUrl}/cards/scan/stats`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      credentials: "include",
      cache: "no-store",
    });

    return handleResponse<CardScanStats>(response);
  }
  return {
    scanCardImageApi,
    getCardScanHashesPageApi,
    getCardScanDebugCapturesApi,
    updateCardScanDebugCaptureApi,
    getCardScanStatsApi,
  };
}
