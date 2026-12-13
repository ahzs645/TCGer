// @tcger-feature {"id":"scanner.debug.scanSounds","platform":"web","status":"planned","limitation":"Developer scan sounds and previews are pending."}
// @tcger-feature {"id":"scanner.capture.gameRetry","platform":"web","status":"planned","limitation":"Switching games requires a new capture. The same-photo game retry is pending."}
// @tcger-feature {"id":"scanner.capture.manual","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.capture.photo","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.mode.pokemon","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.mode.yugioh","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.mode.mtg","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.engine.serverHash","platform":"web","status":"implemented","modes":["server"],"requires":["authenticated-server"]}
// @tcger-feature {"id":"scanner.results.addToBinder","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.serverCapture","platform":"web","status":"implemented","modes":["server"],"requires":["authenticated-server"]}
// @tcger-feature {"id":"scanner.debug.captureBrowser","platform":"web","status":"implemented","modes":["server"],"requires":["authenticated-server"]}
// @tcger-feature {"id":"scanner.debug.devModeRecording","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.attemptImages","platform":"web","status":"partial","limitation":"Source and derived artifacts are retained; every internal recognition-attempt crop is not exposed."}
// @tcger-feature {"id":"scanner.debug.sessionManagement","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.decisionDiagnostics","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.debug.feedbackLabels","platform":"web","status":"implemented","modes":["server"],"requires":["authenticated-server"]}

"use client";
import { usePackageCapabilities } from "@/components/game-features/package-capabilities";

import { gameLabel } from "@/lib/utils";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  Loader2,
  Search,
  Sparkles,
  Target,
  Video,
} from "lucide-react";

import {
  ScanIntakeRecovery,
  QUICK_SCAN_INTAKE_KEY,
  useSavedScanIntake,
} from "./intake-recovery";
import { useServerFeatures } from "@/lib/api/health";
import {
  prepareIntakeDraft,
  submitIntakeDraft,
  finishIntakeDraft,
} from "@/lib/intake/durable-intake";
import { fetchCardByIdApi, searchCardsApi } from "@/lib/api-client";
import {
  getCardScanDebugCapturesApi,
  getCardScanStatsApi,
  scanCardImageApi,
  updateCardScanDebugCaptureApi,
  type CardScanDebugCaptureSummary,
  type CardScanMatch,
  type CardScanReviewTag,
  type CardScanResponse,
  type CardScanStats,
} from "@/lib/api/scan";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn, GAME_LABELS, getCardBackImage } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { useCollectionsStore } from "@/stores/collections";
import { useGameFilterStore } from "@/stores/game-filter";
import {
  capturePrivateSession,
  subscribePrivateSession,
} from "@/lib/private-session";
import { cardGeometryClient } from "@/lib/api/card-geometry";
import {
  CaptureCancelledError,
  CaptureGeneration,
  quadArea,
  resolveCaptureGeometry,
  type ScannerEngine,
} from "@/lib/scan/capture-geometry";
import {
  scannerInDemo,
  useCaptureProcessing,
  useGeometryAvailability,
} from "@/lib/scan/use-capture-processing";
import {
  captureCanvasBlob,
  readCaptureCanvas,
  warpCaptureCanvas,
} from "@/lib/scan/capture-warp";
import { detectCards, ensureYoloModel } from "@/lib/scan/yolo-detector";
import { recognizeCrop } from "@/lib/scan/recognize-crop";
import { useVideoScanData } from "./use-video-scan-data";
import type { Card as CardType } from "@/types/card";
import {
  isSupportedScannerTcg,
  type SupportedTcg,
  type VideoQuad,
} from "@/lib/scan/scan-types";

import { useShallow } from "zustand/react/shallow";
type ScanFilter = SupportedTcg | "all";
type ResolvedCards = Record<string, CardType | null>;
type SelectedFileSource = "file-picker" | "live-camera-frame";

function resultKey(match: Pick<CardScanMatch, "tcg" | "externalId">): string {
  return `${match.tcg}:${match.externalId}`;
}

function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function confidenceTone(confidence: number): string {
  if (confidence >= 0.9) {
    return "bg-emerald-500/10 text-emerald-700 border-emerald-300";
  }
  if (confidence >= 0.7) {
    return "bg-amber-500/10 text-amber-700 border-amber-300";
  }
  return "bg-rose-500/10 text-rose-700 border-rose-300";
}

const REVIEW_TAG_OPTIONS: Array<{
  value: CardScanReviewTag;
  label: string;
}> = [
  { value: "wrong_printing", label: "Wrong Printing" },
  { value: "wrong_species", label: "Wrong Species" },
  { value: "bad_crop", label: "Bad Crop" },
  { value: "blur", label: "Blur" },
  { value: "glare", label: "Glare" },
  { value: "multiple_cards", label: "Multiple Cards" },
  { value: "energy_or_trainer", label: "Energy / Trainer" },
  { value: "no_card_present", label: "No Card Present" },
];

function formatQuality(
  quality?: { score?: number | null } | null,
): string | null {
  if (
    quality?.score === undefined ||
    quality?.score === null ||
    Number.isNaN(quality.score)
  ) {
    return null;
  }
  return `${Math.round(quality.score * 100)}%`;
}

function feedbackTone(
  status: CardScanDebugCaptureSummary["feedbackStatus"],
): string {
  switch (status) {
    case "correct":
      return "bg-emerald-500/10 text-emerald-700 border-emerald-300";
    case "incorrect":
      return "bg-rose-500/10 text-rose-700 border-rose-300";
    case "needs_review":
      return "bg-amber-500/10 text-amber-700 border-amber-300";
    default:
      return "bg-slate-500/10 text-slate-700 border-slate-300";
  }
}

function formatFeedbackLabel(
  status: CardScanDebugCaptureSummary["feedbackStatus"],
): string {
  switch (status) {
    case "correct":
      return "Confirmed";
    case "incorrect":
      return "Wrong";
    case "needs_review":
      return "Needs Review";
    default:
      return "Unreviewed";
  }
}

function formatCaptureTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function formatDuration(value?: number | null): string | null {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return null;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)}s`;
  }
  return `${Math.round(value)}ms`;
}

function formatReviewTag(tag: CardScanReviewTag): string {
  return (
    REVIEW_TAG_OPTIONS.find((entry) => entry.value === tag)?.label ??
    tag.replace(/_/g, " ")
  );
}

function formatRevision(
  revision?: { revision: string; total: number | null } | null,
): string {
  if (!revision) {
    return "unknown";
  }

  return revision.total !== null
    ? `${revision.revision} · ${revision.total.toLocaleString()} entries`
    : revision.revision;
}

function cameraDisplayName(device: MediaDeviceInfo, index: number): string {
  const label = device.label.toLowerCase();
  if (label.includes("ultra") || label.includes("0.5")) return "Ultra Wide";
  if (label.includes("tele") || label.includes("zoom")) return "Telephoto";
  if (
    label.includes("back") ||
    label.includes("rear") ||
    label.includes("environment")
  ) {
    return index === 0 ? "Main Camera" : `Back Camera ${index + 1}`;
  }
  return index === 0 ? "Main Camera" : `Camera ${index + 1}`;
}

function preferRearCameras(
  devices: MediaDeviceInfo[],
  activeDeviceId?: string,
): MediaDeviceInfo[] {
  const videoDevices = devices.filter((device) => device.kind === "videoinput");
  const rearDevices = videoDevices.filter((device) => {
    const label = device.label.toLowerCase();
    return (
      label.includes("back") ||
      label.includes("rear") ||
      label.includes("environment") ||
      label.includes("ultra") ||
      label.includes("tele")
    );
  });
  if (rearDevices.length) return rearDevices;

  // Camera labels are browser- and locale-specific. If we cannot confidently
  // identify rear lenses, keep only the stream that `facingMode: environment`
  // selected instead of accidentally offering the selfie camera.
  return activeDeviceId
    ? videoDevices.filter((device) => device.deviceId === activeDeviceId)
    : [];
}

export function CardScanPanel() {
  const packageScanners = usePackageCapabilities().filter((c) => c.scanner);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const { token, isAuthenticated } = useAuthStore(
    useShallow((state) => ({
      token: state.token,
      isAuthenticated: state.isAuthenticated,
    })),
  );
  const selectedGame = useGameFilterStore((state) => state.selectedGame);
  const [scanFilter, setScanFilter] = useState<ScanFilter>(
    selectedGame === "all" || !isSupportedScannerTcg(selectedGame)
      ? "all"
      : selectedGame,
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFileSource, setSelectedFileSource] =
    useState<SelectedFileSource | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stats, setStats] = useState<CardScanStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [result, setResult] = useState<Omit<CardScanResponse, "hash"> | null>(
    null,
  );
  const [resolvedCards, setResolvedCards] = useState<ResolvedCards>({});
  const [scanError, setScanError] = useState<string | null>(null);
  const [debugCaptureError, setDebugCaptureError] = useState<string | null>(
    null,
  );
  const [isScanning, setIsScanning] = useState(false);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [isResolvingCards, setIsResolvingCards] = useState(false);
  const [saveDebugCapture, setSaveDebugCapture] = useState(true);
  const [captureNotes, setCaptureNotes] = useState("");
  const [debugCaptures, setDebugCaptures] = useState<
    CardScanDebugCaptureSummary[]
  >([]);
  const [debugCapturesError, setDebugCapturesError] = useState<string | null>(
    null,
  );
  const [isLoadingDebugCaptures, setIsLoadingDebugCaptures] = useState(false);
  const [updatingCaptureId, setUpdatingCaptureId] = useState<string | null>(
    null,
  );
  const [cameraMode, setCameraMode] = useState<"idle" | "starting" | "live">(
    "idle",
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [liveCameraSupported, setLiveCameraSupported] = useState(false);
  const [liveCameraUnavailableReason, setLiveCameraUnavailableReason] =
    useState<string | null>(null);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraDeviceId, setSelectedCameraDeviceId] = useState("");
  const [manualMatchCard, setManualMatchCard] = useState<CardType | null>(null);
  const [manualSearchOpen, setManualSearchOpen] = useState(false);
  const [manualSearchQuery, setManualSearchQuery] = useState("");
  const [manualSearchResults, setManualSearchResults] = useState<CardType[]>(
    [],
  );
  const [manualSearchError, setManualSearchError] = useState<string | null>(
    null,
  );
  const [isSearchingManually, setIsSearchingManually] = useState(false);
  const [matchConfirmed, setMatchConfirmed] = useState(false);
  const { engine, chooseEngine, connected, demo } = useCaptureProcessing(token);
  const geometryService = useGeometryAvailability(token, connected);
  const captureGeneration = useRef(new CaptureGeneration());
  const mounted = useRef(true);
  const [geometryNotice, setGeometryNotice] = useState("");
  const [outline, setOutline] = useState<{
    file: File;
    quad: VideoQuad;
    width: number;
    height: number;
  } | null>(null);
  const callbacks = useMemo(
    () => ({
      onHashStatus: () => {},
      onHashCount: () => {},
      onLoadingChange: () => {},
    }),
    [],
  );
  const { ensureEmbeddingIndexes } = useVideoScanData(token, callbacks);
  useEffect(() => {
    captureGeneration.current.invalidate();
  }, [engine, scanFilter, token, demo]);
  useEffect(() => {
    mounted.current = true;
    const captures = captureGeneration.current;
    const unsubscribe = subscribePrivateSession(() => {
      captures.invalidate();
      setResult(null);
      setOutline(null);
      setGeometryNotice("");
    });
    return () => {
      mounted.current = false;
      captures.invalidate();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (selectedGame !== "all" && isSupportedScannerTcg(selectedGame)) {
      setScanFilter(selectedGame);
    } else if (selectedGame !== "all") {
      setScanFilter("all");
    }
  }, [selectedGame]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      if (liveStreamRef.current) {
        liveStreamRef.current.getTracks().forEach((track) => track.stop());
        liveStreamRef.current = null;
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const hasMediaDevices =
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia;
    const hasSecureContext = window.isSecureContext;

    if (hasMediaDevices && hasSecureContext) {
      setLiveCameraSupported(true);
      setLiveCameraUnavailableReason(null);
      return;
    }

    setLiveCameraSupported(false);
    if (!hasMediaDevices) {
      setLiveCameraUnavailableReason(
        "This browser does not expose a live camera stream. Still-photo capture remains available.",
      );
      return;
    }

    setLiveCameraUnavailableReason(
      "Live camera preview needs HTTPS or localhost. On plain HTTP, use Take Photo / Upload instead.",
    );
  }, []);

  useEffect(() => {
    if (!token || !isAuthenticated) {
      setStats(null);
      setStatsError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingStats(true);
    setStatsError(null);

    getCardScanStatsApi(token)
      .then((nextStats) => {
        if (cancelled) return;
        setStats(nextStats);
      })
      .catch((error) => {
        if (cancelled) return;
        setStatsError(
          error instanceof Error
            ? error.message
            : "Unable to load scan index stats.",
        );
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoadingStats(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, isAuthenticated]);

  useEffect(() => {
    if (!token || !isAuthenticated) {
      setDebugCaptures([]);
      setDebugCapturesError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingDebugCaptures(true);
    setDebugCapturesError(null);

    getCardScanDebugCapturesApi({ token, limit: 8 })
      .then((response) => {
        if (cancelled) return;
        setDebugCaptures(response.captures);
      })
      .catch((error) => {
        if (cancelled) return;
        setDebugCapturesError(
          error instanceof Error
            ? error.message
            : "Unable to load saved debug captures.",
        );
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoadingDebugCaptures(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, isAuthenticated]);

  useEffect(() => {
    if (!token || !result?.candidates.length) {
      setResolvedCards({});
      return;
    }

    let cancelled = false;
    setIsResolvingCards(true);

    const uniqueCandidates = Array.from(
      new Map(
        result.candidates.map((candidate) => [resultKey(candidate), candidate]),
      ).values(),
    );

    Promise.all(
      uniqueCandidates.map(async (candidate) => {
        try {
          const card = await fetchCardByIdApi({
            tcg: candidate.tcg,
            cardId: candidate.externalId,
            token,
          });
          return [resultKey(candidate), card] as const;
        } catch {
          return [resultKey(candidate), null] as const;
        }
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        setResolvedCards(Object.fromEntries(entries));
      })
      .finally(() => {
        if (cancelled) return;
        setIsResolvingCards(false);
      });

    return () => {
      cancelled = true;
    };
  }, [result, token]);

  const handleChooseFile = () => {
    inputRef.current?.click();
  };

  const updateSelectedFile = (
    nextFile: File | null,
    source: SelectedFileSource | null = null,
  ) => {
    captureGeneration.current.invalidate();
    setOutline(null);
    setGeometryNotice("");
    setSelectedFile(nextFile);
    setSelectedFileSource(source);
    setScanError(null);
    setDebugCaptureError(null);
    setResult(null);
    setResolvedCards({});
    setManualMatchCard(null);
    setMatchConfirmed(false);
    setManualSearchOpen(false);
    setManualSearchResults([]);
    setManualSearchError(null);
    setPreviewUrl((previousUrl) => {
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }
      return nextFile ? URL.createObjectURL(nextFile) : null;
    });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0] ?? null;
    if (!nextFile) {
      return;
    }

    updateSelectedFile(nextFile, "file-picker");
  };

  const handleClear = () => {
    stopLiveCamera();
    updateSelectedFile(null, null);
    setCameraError(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const stopLiveCamera = () => {
    captureGeneration.current.invalidate();
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((track) => track.stop());
      liveStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraMode("idle");
  };

  const refreshCameraDevices = async (activeDeviceId?: string) => {
    const devices = preferRearCameras(
      await navigator.mediaDevices.enumerateDevices(),
      activeDeviceId,
    );
    setCameraDevices(devices);
    setSelectedCameraDeviceId((current) => {
      if (
        activeDeviceId &&
        devices.some((device) => device.deviceId === activeDeviceId)
      ) {
        return activeDeviceId;
      }
      if (current && devices.some((device) => device.deviceId === current)) {
        return current;
      }
      return devices[0]?.deviceId ?? "";
    });
  };

  const handleStartLiveCamera = async (deviceId = selectedCameraDeviceId) => {
    if (!liveCameraSupported) {
      return;
    }

    setCameraError(null);
    setCameraMode("starting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId
            ? { deviceId: { exact: deviceId } }
            : { facingMode: { ideal: "environment" } }),
        },
      });

      if (liveStreamRef.current) {
        liveStreamRef.current.getTracks().forEach((track) => track.stop());
      }

      liveStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      const activeDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
      await refreshCameraDevices(activeDeviceId).catch(() => undefined);
      setCameraMode("live");
    } catch (error) {
      setCameraMode("idle");
      setCameraError(
        error instanceof Error
          ? error.message
          : "Unable to open the camera preview.",
      );
    }
  };

  const handleCameraChange = async (deviceId: string) => {
    setSelectedCameraDeviceId(deviceId);
    if (cameraMode === "live") {
      await handleStartLiveCamera(deviceId);
    }
  };

  const handleCaptureFrame = async () => {
    const origin = capturePrivateSession(token);
    const request = captureGeneration.current.begin(
      () => mounted.current && origin.current(),
    );
    const video = videoRef.current;
    const canvas = captureCanvasRef.current;

    if (
      !video ||
      !canvas ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      setCameraError(
        "The live camera preview is not ready yet. Wait a moment and try again.",
      );
      return;
    }

    const longestSide = Math.max(video.videoWidth, video.videoHeight);
    const scale = longestSide > 1600 ? 1600 / longestSide : 1;

    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Unable to capture a frame from the live preview.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.92);
    });
    if (!request.current()) return;

    if (!blob) {
      setCameraError("Unable to encode the captured frame.");
      return;
    }

    const file = new File([blob], `card-scan-${Date.now()}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });

    updateSelectedFile(file, "live-camera-frame");
    stopLiveCamera();
  };

  const handleScan = async () => {
    if (isScanning) return;
    if (!selectedFile) {
      setScanError("Choose a photo or capture one from your camera first.");
      return;
    }
    const origin = capturePrivateSession(token);
    const wasDemo = scannerInDemo(token);
    const request = captureGeneration.current.begin(
      () =>
        mounted.current && origin.current() && scannerInDemo(token) === wasDemo,
    );
    setIsScanning(true);
    setScanError(null);
    setDebugCaptureError(null);

    try {
      const source = await readCaptureCanvas(selectedFile);
      request.assertCurrent();
      let quad: VideoQuad;
      if (
        outline?.file === selectedFile &&
        outline.width === source.width &&
        outline.height === source.height
      ) {
        quad = outline.quad;
        setGeometryNotice(
          "Using your reviewed corners. No photo is uploaded for outline detection on this scan.",
        );
      } else {
        let fullPhotoFallback = false;
        const geometry = await resolveCaptureGeometry({
          engine,
          connected,
          demo,
          available: geometryService.available,
          width: source.width,
          height: source.height,
          request,
          server: async () => {
            const image = await captureCanvasBlob(source);
            request.assertCurrent();
            return cardGeometryClient.detect({
              token: token!,
              image,
              signal: request.signal,
            });
          },
          local: async () => {
            try {
              await ensureYoloModel();
              request.assertCurrent();
              const detected = await detectCards(source);
              request.assertCurrent();
              if (detected.length)
                return detected.map((detection) => detection.quad);
            } catch {
              request.assertCurrent();
            }
            fullPhotoFallback = true;
            return [
              [
                { x: 0, y: 0 },
                { x: source.width - 1, y: 0 },
                { x: source.width - 1, y: source.height - 1 },
                { x: 0, y: source.height - 1 },
              ],
            ];
          },
        });
        request.assertCurrent();
        quad = geometry.quads.sort((a, b) => quadArea(b) - quadArea(a))[0];
        setOutline({
          file: selectedFile,
          quad,
          width: source.width,
          height: source.height,
        });
        setGeometryNotice(
          `${geometry.notice}${fullPhotoFallback ? " Full photo selected: move the blue corners to the card edges." : ""}${geometry.quads.length > 1 ? " The largest card is selected. Use Camera & pages for a multi-card photo." : ""}`,
        );
      }
      const crop = warpCaptureCanvas(source, quad);
      let nextResult: Omit<CardScanResponse, "hash">;
      const serverRecognition =
        connected && (engine === "embedding" || engine === "phash");
      if (serverRecognition) {
        const image = await captureCanvasBlob(crop);
        request.assertCurrent();
        nextResult = await scanCardImageApi({
          file: new File([image], "card.jpg", { type: "image/jpeg" }),
          token: token!,
          tcg: scanFilter,
          scanEngine: engine,
          saveDebugCapture,
          captureSource: selectedFileSource ?? "file-picker",
          captureNotes,
          signal: request.signal,
        });
      } else {
        const indexes = await ensureEmbeddingIndexes(scanFilter);
        request.assertCurrent();
        if (!indexes.length)
          throw new Error(
            "No on-device recognition package is available for this game.",
          );
        const candidates = await recognizeCrop(crop, indexes);
        request.assertCurrent();
        const best = candidates[0];
        const match =
          best?.passedThreshold && !best.requiresPrintingChoice ? best : null;
        nextResult = {
          match,
          candidates,
          meta: {
            perspectiveCorrected: true,
            catalogDecision: { accepted: Boolean(match) },
          },
        };
      }
      request.assertCurrent();
      setResult(nextResult);
      setManualMatchCard(null);
      setMatchConfirmed(false);
      setDebugCaptureError(nextResult.debugCaptureError ?? null);
      if (nextResult.debugCapture) {
        setDebugCaptures((previous) =>
          [
            nextResult.debugCapture!,
            ...previous.filter(
              (capture) => capture.id !== nextResult.debugCapture!.id,
            ),
          ].slice(0, 8),
        );
      }
      if (serverRecognition) {
        const nextStats = await getCardScanStatsApi(token!).catch(() => null);
        request.assertCurrent();
        if (nextStats) setStats(nextStats);
      }
    } catch (error) {
      if (request.current() && !(error instanceof CaptureCancelledError)) {
        setResult(null);
        setResolvedCards({});
        setScanError(
          error instanceof Error ? error.message : "Scanning failed.",
        );
      }
    } finally {
      if (mounted.current) setIsScanning(false);
    }
  };

  const updateOutline = (quad: VideoQuad) => {
    captureGeneration.current.invalidate();
    setOutline((previous) => (previous ? { ...previous, quad } : null));
    setResult(null);
    setMatchConfirmed(false);
    setGeometryNotice(
      "Your adjusted corners are in use. Scan Card preserves these corners.",
    );
  };

  const openManualMatchSearch = () => {
    const suggestedQuery = manualMatchCard?.name ?? result?.match?.name ?? "";
    setManualSearchQuery((current) => current || suggestedQuery);
    setManualSearchError(null);
    setManualSearchOpen(true);
  };

  const handleManualSearch = async () => {
    const query = manualSearchQuery.trim();
    if (!query) {
      setManualSearchError("Enter a card name, number, or set.");
      return;
    }

    setIsSearchingManually(true);
    setManualSearchError(null);
    try {
      const cards = await searchCardsApi({ query, tcg: scanFilter, token });
      setManualSearchResults(cards);
      if (!cards.length) {
        setManualSearchError("No catalog cards matched that search.");
      }
    } catch (error) {
      setManualSearchError(
        error instanceof Error
          ? error.message
          : "Unable to search the catalog.",
      );
    } finally {
      setIsSearchingManually(false);
    }
  };

  const handleManualMatchSelected = (card: CardType) => {
    setManualMatchCard(card);
    setMatchConfirmed(false);
    setManualSearchOpen(false);
  };

  const handleCaptureUpdate = async (
    captureId: string,
    updates: {
      feedbackStatus?: CardScanDebugCaptureSummary["feedbackStatus"];
      reviewTags?: CardScanReviewTag[];
    },
  ) => {
    if (!token) {
      return;
    }

    setUpdatingCaptureId(captureId);
    setDebugCapturesError(null);

    try {
      const response = await updateCardScanDebugCaptureApi({
        captureId,
        token,
        feedbackStatus: updates.feedbackStatus,
        reviewTags: updates.reviewTags,
      });

      setDebugCaptures((previous) =>
        previous.map((capture) =>
          capture.id === response.capture.id ? response.capture : capture,
        ),
      );
    } catch (error) {
      setDebugCapturesError(
        error instanceof Error
          ? error.message
          : "Unable to update debug capture feedback.",
      );
    } finally {
      setUpdatingCaptureId(null);
    }
  };

  const handleCaptureFeedback = async (
    captureId: string,
    feedbackStatus: CardScanDebugCaptureSummary["feedbackStatus"],
  ) => {
    await handleCaptureUpdate(captureId, { feedbackStatus });
  };

  const handleCaptureTagToggle = async (
    capture: CardScanDebugCaptureSummary,
    reviewTag: CardScanReviewTag,
  ) => {
    const nextTags = capture.reviewTags.includes(reviewTag)
      ? capture.reviewTags.filter((tag) => tag !== reviewTag)
      : [...capture.reviewTags, reviewTag];

    await handleCaptureUpdate(capture.id, { reviewTags: nextTags });
  };

  const manualMatch: CardScanMatch | null = manualMatchCard
    ? {
        externalId: manualMatchCard.id,
        tcg: manualMatchCard.tcg,
        name: manualMatchCard.name,
        setCode: manualMatchCard.setCode ?? null,
        setName: manualMatchCard.setName ?? null,
        rarity: manualMatchCard.rarity ?? null,
        imageUrl:
          manualMatchCard.imageUrlSmall ?? manualMatchCard.imageUrl ?? null,
        confidence: 1,
        distance: 0,
        printingResolutionProvenance: "user_selected",
        requiresPrintingChoice: false,
      }
    : null;
  const bestMatch = manualMatch ?? result?.match ?? null;
  const bestMatchCard =
    manualMatchCard ?? (bestMatch ? resolvedCards[resultKey(bestMatch)] : null);
  const scanMeta = result?.meta ?? null;
  const otherCandidates =
    result?.candidates.filter((candidate) => {
      if (!bestMatch) {
        return true;
      }
      return resultKey(candidate) !== resultKey(bestMatch);
    }) ?? [];

  return (
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]" data-oid="w.4k983">
      <ScanIntakeRecovery />
      <Card className="overflow-hidden border-dashed" data-oid="yubn0jd">
        <CardHeader data-oid="9_dwbwx">
          <CardTitle className="flex items-center gap-2" data-oid=":1pdwa-">
            <Camera className="h-5 w-5" data-oid="3975b91" />
            Scan Input
          </CardTitle>
          <CardDescription data-oid="bojbjtr">
            Upload a card photo or open your phone camera. Precision finds its
            outline before matching; you can adjust the corners and orientation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5" data-oid="4pm8r05">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileChange}
            data-oid="znu93:2"
          />

          <canvas
            ref={captureCanvasRef}
            className="hidden"
            data-oid="utydvu8"
          />

          <div
            className="overflow-hidden rounded-xl border bg-muted/40"
            data-oid="lkh4upk"
          >
            {cameraMode === "live" ? (
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className="h-72 w-full bg-black object-cover"
                data-oid="yk7y1xt"
              />
            ) : previewUrl ? (
              <div className="relative">
                <img
                  src={previewUrl}
                  alt="Selected card preview"
                  className={
                    outline
                      ? "block h-auto w-full"
                      : "h-72 w-full object-contain bg-muted/30 p-4"
                  }
                  data-oid="-3hfwqa"
                />
                {outline && (
                  <svg
                    className="absolute inset-0 h-full w-full touch-none"
                    viewBox={`0 0 ${outline.width} ${outline.height}`}
                    aria-label="Card outline for corner correction"
                  >
                    <polygon
                      points={outline.quad
                        .map((point) => `${point.x},${point.y}`)
                        .join(" ")}
                      fill="#38bdf820"
                      stroke="#38bdf8"
                      strokeWidth={Math.max(2, outline.width / 300)}
                    />
                    {outline.quad.map((point, corner) => (
                      <circle
                        key={corner}
                        cx={point.x}
                        cy={point.y}
                        r={outline.width / 45}
                        fill="#38bdf8"
                        onPointerDown={(event) =>
                          event.currentTarget.setPointerCapture(event.pointerId)
                        }
                        onPointerMove={(event) => {
                          if (
                            !event.currentTarget.hasPointerCapture(
                              event.pointerId,
                            )
                          )
                            return;
                          const rect =
                            event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                          updateOutline(
                            outline.quad.map((point, index) =>
                              index === corner
                                ? {
                                    x: Math.max(
                                      0,
                                      Math.min(
                                        outline.width,
                                        ((event.clientX - rect.left) /
                                          rect.width) *
                                          outline.width,
                                      ),
                                    ),
                                    y: Math.max(
                                      0,
                                      Math.min(
                                        outline.height,
                                        ((event.clientY - rect.top) /
                                          rect.height) *
                                          outline.height,
                                      ),
                                    ),
                                  }
                                : point,
                            ) as VideoQuad,
                          );
                        }}
                        onPointerUp={(event) =>
                          event.currentTarget.releasePointerCapture(
                            event.pointerId,
                          )
                        }
                      />
                    ))}
                  </svg>
                )}
              </div>
            ) : (
              <div
                className="flex h-72 flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.9),_rgba(244,244,245,0.6)_55%,_rgba(228,228,231,0.9))] p-6 text-center"
                data-oid="0e2z9ok"
              >
                <Camera
                  className="h-10 w-10 text-muted-foreground"
                  data-oid="5y8z3d:"
                />
                <div className="space-y-1" data-oid="jpp63i-">
                  <p className="font-medium" data-oid="pohdlwd">
                    No photo selected
                  </p>
                  <p
                    className="text-sm text-muted-foreground"
                    data-oid="m0iw_e_"
                  >
                    Use a straight-on shot with the full card in frame for the
                    best first-pass match.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="image-scanner-processing">Processing</Label>
            <Select
              value={engine}
              onValueChange={(value) => {
                captureGeneration.current.invalidate();
                chooseEngine(value as ScannerEngine);
                setResult(null);
                setGeometryNotice("");
              }}
            >
              <SelectTrigger id="image-scanner-processing">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="precision" disabled={!connected}>
                  Precision (server)
                </SelectItem>
                <SelectItem value="local">On this device</SelectItem>
                <SelectItem value="embedding" disabled={!connected}>
                  Server embedding
                </SelectItem>
                <SelectItem value="phash" disabled={!connected}>
                  Server image matching
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {engine === "local" || !connected
                ? "Outlines and recognition run on this device. No photo is uploaded for scanning."
                : engine === "precision"
                  ? "The final photo is sent to your connected server for outlines. Recognition runs on this device."
                  : "The final photo and card crop are sent to your connected server for outlines and recognition."}
            </p>
            {engine !== "local" && connected && (
              <p className="text-xs text-muted-foreground">
                {geometryService.checking
                  ? "Checking precision outlines…"
                  : geometryService.available
                    ? "Precision outlines ready."
                    : "Precision unavailable; the scanner will use local or manual corners."}{" "}
                {!geometryService.available && (
                  <button
                    type="button"
                    className="underline"
                    disabled={geometryService.checking || isScanning}
                    onClick={geometryService.retry}
                  >
                    Check again
                  </button>
                )}
              </p>
            )}
            {geometryNotice && (
              <p
                role="status"
                className="text-sm"
                data-testid="image-geometry-status"
              >
                {geometryNotice}
              </p>
            )}
            {outline && (
              <div className="flex flex-wrap gap-2">
                <p className="w-full text-xs text-muted-foreground">
                  Drag the blue corners, then Scan Card again. Geometric corners
                  do not determine the printed top.
                </p>
                <Button
                  variant="outline"
                  disabled={isScanning}
                  onClick={() =>
                    updateOutline([
                      outline.quad[3],
                      outline.quad[0],
                      outline.quad[1],
                      outline.quad[2],
                    ])
                  }
                >
                  Rotate crop 90°
                </Button>
                <Button
                  variant="outline"
                  disabled={isScanning}
                  onClick={() => {
                    captureGeneration.current.invalidate();
                    setOutline(null);
                    setResult(null);
                    setGeometryNotice(
                      "Choose Scan Card to detect its outline again.",
                    );
                  }}
                >
                  Reset outline
                </Button>
              </div>
            )}
            {isScanning && (
              <Button
                variant="outline"
                onClick={() => {
                  captureGeneration.current.invalidate();
                  setGeometryNotice(
                    "Scan cancelled. Existing corners are preserved.",
                  );
                }}
              >
                Cancel scan
              </Button>
            )}
          </div>

          {(liveCameraUnavailableReason || cameraError) && (
            <div
              className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950"
              data-oid="kuo3q7w"
            >
              {cameraError ?? liveCameraUnavailableReason}
            </div>
          )}

          {cameraDevices.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="scanner-camera">Camera</Label>
              <Select
                value={selectedCameraDeviceId}
                onValueChange={(value) => void handleCameraChange(value)}
              >
                <SelectTrigger id="scanner-camera">
                  <SelectValue placeholder="Main Camera" />
                </SelectTrigger>
                <SelectContent>
                  {cameraDevices.map((device, index) => (
                    <SelectItem key={device.deviceId} value={device.deviceId}>
                      {cameraDisplayName(device, index)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                TCGer starts with the main rear camera. Change lenses only when
                focus or framing needs it.
              </p>
            </div>
          )}

          <div className="space-y-2" data-oid="3upg5jk">
            <label className="text-sm font-medium" data-oid="v417g0p">
              Scan Scope
            </label>
            <Select
              value={scanFilter}
              onValueChange={(value) => {
                captureGeneration.current.invalidate();
                setScanFilter(value as ScanFilter);
              }}
              data-oid="2u8za.7"
            >
              <SelectTrigger data-oid="dcufd50">
                <SelectValue
                  placeholder="Auto-detect game"
                  data-oid="erop5k."
                />
              </SelectTrigger>
              <SelectContent data-oid="gf8lvss">
                <SelectItem value="all" data-oid="k2qvbg:">
                  Auto-detect across all games
                </SelectItem>
                <SelectItem value="yugioh" data-oid="i4kpa4a">
                  {GAME_LABELS.yugioh}
                </SelectItem>
                <SelectItem value="magic" data-oid="e_enddk">
                  {GAME_LABELS.magic}
                </SelectItem>
                <SelectItem value="pokemon" data-oid="4:rkdzv">
                  {GAME_LABELS.pokemon}
                </SelectItem>
                {[...new Set(packageScanners.map((c) => c.gameId))]
                  .filter((id) => !["pokemon", "magic", "yugioh"].includes(id))
                  .map((id) => (
                    <SelectItem key={id} value={id}>
                      {gameLabel(id)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div
            className={
              (engine === "phash" || engine === "embedding") && connected
                ? "space-y-3 rounded-xl border bg-muted/30 p-4"
                : "hidden"
            }
            data-oid="pd_-8zj"
          >
            <div
              className="flex items-start justify-between gap-4"
              data-oid="x-:n7x."
            >
              <div className="space-y-1" data-oid="h:jcizy">
                <Label
                  htmlFor="save-debug-capture"
                  className="text-sm font-medium"
                  data-oid=":hhzg7c"
                >
                  Save Debug Capture
                </Label>
                <p className="text-sm text-muted-foreground" data-oid="::._ro7">
                  Store the uploaded image, server guess, candidates, and scan
                  metadata so you can build a training/debug dataset from your
                  phone.
                </p>
              </div>
              <Switch
                id="save-debug-capture"
                checked={saveDebugCapture}
                onCheckedChange={setSaveDebugCapture}
                data-oid="jhk.lk5"
              />
            </div>

            {saveDebugCapture ? (
              <div className="space-y-2" data-oid="skw:6i9">
                <Label
                  htmlFor="capture-notes"
                  className="text-xs uppercase tracking-wide text-muted-foreground"
                  data-oid="8aw2w8j"
                >
                  Notes
                </Label>
                <Textarea
                  id="capture-notes"
                  value={captureNotes}
                  onChange={(event) => setCaptureNotes(event.target.value)}
                  placeholder="Optional context, such as video timestamp, lighting issue, or why this sample is interesting."
                  rows={3}
                  data-oid="y8pugqw"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2" data-oid="f3yjbdg">
            <Button
              type="button"
              onClick={handleChooseFile}
              className="gap-2"
              data-oid=".xlg8_s"
            >
              <Camera className="h-4 w-4" data-oid="0_7f298" />
              Take Photo / Upload
            </Button>
            {cameraMode === "live" ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleCaptureFrame}
                  className="gap-2"
                  data-oid="pgkv8t9"
                >
                  <Target className="h-4 w-4" data-oid=":-ugxbb" />
                  Capture Frame
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={stopLiveCamera}
                  data-oid="j_wen7q"
                >
                  Stop Camera
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleStartLiveCamera()}
                disabled={!liveCameraSupported || cameraMode === "starting"}
                className="gap-2"
                data-oid="-2_6o1s"
              >
                {cameraMode === "starting" ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    data-oid="jw2cnae"
                  />
                ) : (
                  <Video className="h-4 w-4" data-oid="7h:3.ro" />
                )}
                Live Camera
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={handleScan}
              disabled={isScanning || !selectedFile}
              data-oid="l2oa4kg"
            >
              {isScanning ? (
                <Loader2 className="h-4 w-4 animate-spin" data-oid="7-:.eer" />
              ) : (
                <Target className="h-4 w-4" data-oid="c0cjouf" />
              )}
              Scan Card
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleClear}
              disabled={!selectedFile && !result}
              data-oid="na6ze-n"
            >
              Reset
            </Button>
          </div>

          {selectedFile && (
            <div
              className="rounded-lg border bg-background px-3 py-2 text-sm"
              data-oid="zl:uvlz"
            >
              <p className="font-medium" data-oid="c302d6t">
                {selectedFile.name}
              </p>
              <p className="text-muted-foreground" data-oid="hnb5ow6">
                {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
              </p>
            </div>
          )}

          <div
            className="rounded-xl border bg-muted/30 p-4 text-sm"
            data-oid="wmcahwd"
          >
            <p className="font-medium" data-oid="1_viq:t">
              Phone Testing Notes
            </p>
            <p className="mt-1 text-muted-foreground" data-oid="invx4i3">
              Still-photo capture works on the current HTTP test stack. Live
              browser camera preview only becomes available on HTTPS or
              localhost because mobile browsers require a secure context for
              streaming camera access.
            </p>
          </div>

          <div
            className="space-y-3 rounded-xl border bg-muted/30 p-4"
            data-oid="us420sf"
          >
            <div
              className="flex items-center justify-between"
              data-oid="3w4bil9"
            >
              <div data-oid="g68f_9k">
                <p className="text-sm font-medium" data-oid="u98memj">
                  Hash Index
                </p>
                <p className="text-xs text-muted-foreground" data-oid="3_wwoh8">
                  Current server-side scan corpus
                </p>
              </div>
              {isLoadingStats && (
                <Loader2
                  className="h-4 w-4 animate-spin text-muted-foreground"
                  data-oid="4ibfxfd"
                />
              )}
            </div>
            {stats ? (
              <div className="flex flex-wrap gap-2" data-oid="hgqrshu">
                <Badge variant="outline" data-oid="0r04xei">
                  Magic {stats.magic}
                </Badge>
                <Badge variant="outline" data-oid="3z84p1c">
                  Pokémon {stats.pokemon}
                </Badge>
                <Badge variant="outline" data-oid="0lrnfz7">
                  Yu-Gi-Oh! {stats.yugioh}
                </Badge>
                <Badge variant="secondary" data-oid="_-h_g._">
                  Store {stats.storeMode}
                </Badge>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground" data-oid="iuvjywf">
                {statsError ?? "Scan stats will load after sign-in."}
              </p>
            )}
          </div>

          <div
            className="space-y-3 rounded-xl border bg-muted/30 p-4"
            data-oid="-126:3_"
          >
            <div
              className="flex items-center justify-between"
              data-oid="0aoswbj"
            >
              <div data-oid="k.3kfs8">
                <p className="text-sm font-medium" data-oid="4v5:989">
                  Recent Debug Captures
                </p>
                <p className="text-xs text-muted-foreground" data-oid="o8xoq_z">
                  Latest saved samples from this account
                </p>
              </div>
              {isLoadingDebugCaptures && (
                <Loader2
                  className="h-4 w-4 animate-spin text-muted-foreground"
                  data-oid="91kcgeb"
                />
              )}
            </div>

            {debugCaptures.length ? (
              <div className="space-y-3" data-oid="bmrlu5o">
                {debugCaptures.map((capture) => (
                  <div
                    key={capture.id}
                    className="space-y-3 rounded-lg border bg-background p-3"
                    data-oid="ulnok3v"
                  >
                    <div className="flex gap-3" data-oid="c8zz_ah">
                      <img
                        src={capture.sourceImageUrl}
                        alt={capture.bestMatch?.name ?? "Saved scan capture"}
                        className="h-20 w-16 shrink-0 rounded-md border object-cover"
                        data-oid="mr9r.4i"
                      />

                      <div
                        className="min-w-0 flex-1 space-y-2"
                        data-oid="a:nn6y8"
                      >
                        <div
                          className="flex flex-wrap items-center gap-2"
                          data-oid=":400faf"
                        >
                          <Badge
                            className={cn(
                              "border",
                              feedbackTone(capture.feedbackStatus),
                            )}
                            data-oid="ec28-0f"
                          >
                            {formatFeedbackLabel(capture.feedbackStatus)}
                          </Badge>
                          {capture.bestMatch?.confidence !== null &&
                          capture.bestMatch?.confidence !== undefined ? (
                            <Badge variant="outline" data-oid="w277-qp">
                              {formatConfidence(capture.bestMatch.confidence)}
                            </Badge>
                          ) : null}
                          {capture.reviewTags.map((tag) => (
                            <Badge
                              key={tag}
                              variant="secondary"
                              data-oid=".fmzs9x"
                            >
                              {formatReviewTag(tag)}
                            </Badge>
                          ))}
                        </div>
                        <div data-oid="42__82t">
                          <p
                            className="truncate text-sm font-medium"
                            data-oid="vtgoevx"
                          >
                            {capture.bestMatch?.name ?? "No best match"}
                          </p>
                          <p
                            className="text-xs text-muted-foreground"
                            data-oid="-pks-a4"
                          >
                            {capture.bestMatch?.tcg
                              ? gameLabel(capture.bestMatch.tcg)
                              : "Unknown game"}
                            {capture.bestMatch?.distance !== null &&
                            capture.bestMatch?.distance !== undefined
                              ? ` • Distance ${capture.bestMatch.distance}`
                              : ""}
                          </p>
                          <p
                            className="text-xs text-muted-foreground"
                            data-oid="p3axb69"
                          >
                            {formatCaptureTime(capture.createdAt)}
                          </p>
                        </div>
                        <div
                          className="flex flex-wrap gap-2"
                          data-oid="bb2103:"
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={updatingCaptureId === capture.id}
                            onClick={() =>
                              handleCaptureFeedback(capture.id, "correct")
                            }
                            data-oid="bi_kvgb"
                          >
                            Correct
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={updatingCaptureId === capture.id}
                            onClick={() =>
                              handleCaptureFeedback(capture.id, "incorrect")
                            }
                            data-oid="95dia9h"
                          >
                            Wrong
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={updatingCaptureId === capture.id}
                            onClick={() =>
                              handleCaptureFeedback(capture.id, "unreviewed")
                            }
                            data-oid="zuk:glk"
                          >
                            Reset
                          </Button>
                        </div>
                      </div>
                    </div>

                    <details
                      className="rounded-md border bg-muted/20 px-3 py-2 text-sm"
                      data-oid="y7y412u"
                    >
                      <summary
                        className="cursor-pointer select-none font-medium"
                        data-oid="nth1x.o"
                      >
                        Debug details
                      </summary>
                      <div className="mt-3 space-y-3" data-oid="nsuybk_">
                        <div className="space-y-2" data-oid="90j.fvx">
                          <p
                            className="text-xs uppercase tracking-wide text-muted-foreground"
                            data-oid="9x:hgz:"
                          >
                            Derived crops
                          </p>
                          <div
                            className="flex flex-wrap gap-2"
                            data-oid="cjjnna9"
                          >
                            {[
                              {
                                label: "Corrected",
                                url: capture.artifactImages.correctedImageUrl,
                              },
                              {
                                label: "Artwork",
                                url: capture.artifactImages.artworkImageUrl,
                              },
                              {
                                label: "Title",
                                url: capture.artifactImages.titleImageUrl,
                              },
                              {
                                label: "Footer",
                                url: capture.artifactImages.footerImageUrl,
                              },
                            ]
                              .filter((artifact) => artifact.url)
                              .map((artifact) => (
                                <div
                                  key={artifact.label}
                                  className="space-y-1"
                                  data-oid="cgzyoyr"
                                >
                                  <img
                                    src={artifact.url ?? undefined}
                                    alt={`${artifact.label} crop`}
                                    className="h-16 w-16 rounded-md border object-cover"
                                    data-oid="-6u2o6_"
                                  />

                                  <p
                                    className="text-[11px] text-muted-foreground"
                                    data-oid="7iw2.c6"
                                  >
                                    {artifact.label}
                                  </p>
                                </div>
                              ))}
                          </div>
                        </div>

                        <div className="space-y-2" data-oid="iag_iik">
                          <p
                            className="text-xs uppercase tracking-wide text-muted-foreground"
                            data-oid="9:v-eob"
                          >
                            Issue tags
                          </p>
                          <div
                            className="flex flex-wrap gap-2"
                            data-oid="7775kbn"
                          >
                            {REVIEW_TAG_OPTIONS.map((tag) => {
                              const selected = capture.reviewTags.includes(
                                tag.value,
                              );
                              return (
                                <Button
                                  key={tag.value}
                                  type="button"
                                  size="sm"
                                  variant={selected ? "secondary" : "outline"}
                                  disabled={updatingCaptureId === capture.id}
                                  onClick={() =>
                                    handleCaptureTagToggle(capture, tag.value)
                                  }
                                  data-oid="y3sbyq7"
                                >
                                  {tag.label}
                                </Button>
                              );
                            })}
                          </div>
                        </div>

                        <div
                          className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2"
                          data-oid="rnj0wfy"
                        >
                          <p data-oid="-g8v4ja">
                            Total{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.totalMs,
                            ) ?? "n/a"}
                            {" · "}Preprocess{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.preprocessMs,
                            ) ?? "n/a"}
                          </p>
                          <p data-oid="t6avq.a">
                            Hash{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.hashMs,
                            ) ?? "n/a"}
                            {" · "}Feature{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.featureHashMs,
                            ) ?? "n/a"}
                          </p>
                          <p data-oid="m1aazvr">
                            Ranking{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.rankingMs,
                            ) ?? "n/a"}
                            {" · "}Artwork{" "}
                            {formatDuration(
                              capture.diagnostics?.timings?.artworkRerankMs,
                            ) ?? "n/a"}
                          </p>
                          <p data-oid="pdanqgy">
                            Angle{" "}
                            {capture.diagnostics?.geometry?.rotationAngle !==
                              undefined &&
                            capture.diagnostics?.geometry?.rotationAngle !==
                              null
                              ? `${capture.diagnostics.geometry.rotationAngle.toFixed(1)}°`
                              : "n/a"}
                            {" · "}Aspect{" "}
                            {capture.diagnostics?.geometry?.cropAspectRatio !==
                              undefined &&
                            capture.diagnostics?.geometry?.cropAspectRatio !==
                              null
                              ? capture.diagnostics.geometry.cropAspectRatio.toFixed(
                                  3,
                                )
                              : "n/a"}
                          </p>
                          <p data-oid="r0djy80">
                            Contour{" "}
                            {capture.diagnostics?.geometry
                              ?.contourConfidence !== undefined &&
                            capture.diagnostics?.geometry?.contourConfidence !==
                              null
                              ? `${Math.round(capture.diagnostics.geometry.contourConfidence * 100)}%`
                              : "n/a"}
                            {" · "}Score{" "}
                            {capture.diagnostics?.geometry
                              ?.cropCandidateScore !== undefined &&
                            capture.diagnostics?.geometry
                              ?.cropCandidateScore !== null
                              ? `${Math.round(capture.diagnostics.geometry.cropCandidateScore * 100)}%`
                              : "n/a"}
                          </p>
                          <p data-oid="0nn1rsu">
                            Build{" "}
                            {capture.pipeline?.build.gitSha
                              ? capture.pipeline.build.gitSha.slice(0, 12)
                              : "unknown"}
                            {capture.pipeline?.build.imageTag
                              ? ` · ${capture.pipeline.build.imageTag}`
                              : ""}
                          </p>
                          <p data-oid="97t5hfe">
                            Hash DB{" "}
                            {formatRevision(
                              capture.pipeline?.hashDatabase?.dataset,
                            )}
                          </p>
                          <p data-oid="a:.rnca">
                            Artwork DB{" "}
                            {formatRevision(
                              capture.pipeline?.artworkDatabase?.dataset,
                            )}
                          </p>
                          <p data-oid="f9:t:58">
                            Mask{" "}
                            {capture.diagnostics?.geometry?.maskVariant ??
                              "n/a"}
                            {" · "}Points{" "}
                            {capture.diagnostics?.geometry?.contourPoints
                              ?.length ?? 0}
                          </p>
                        </div>

                        {capture.diagnostics?.artwork ? (
                          <div className="space-y-1" data-oid="h6jxbaw">
                            <p
                              className="text-xs uppercase tracking-wide text-muted-foreground"
                              data-oid="wpt-_wc"
                            >
                              Artwork matches
                            </p>
                            <div
                              className="flex flex-wrap gap-2"
                              data-oid="u_1z6x."
                            >
                              {capture.diagnostics.artwork.rerankTopMatches
                                .slice(0, 3)
                                .map((candidate) => (
                                  <Badge
                                    key={`${candidate.externalId}-rerank`}
                                    variant="outline"
                                    data-oid="7jym7qr"
                                  >
                                    {candidate.name} ·{" "}
                                    {Math.round(candidate.similarity * 100)}%
                                  </Badge>
                                ))}
                              {!capture.diagnostics.artwork.rerankTopMatches
                                .length &&
                              capture.diagnostics.artwork.prefilterTopMatches
                                .length
                                ? capture.diagnostics.artwork.prefilterTopMatches
                                    .slice(0, 3)
                                    .map((candidate) => (
                                      <Badge
                                        key={`${candidate.externalId}-prefilter`}
                                        variant="outline"
                                        data-oid="ujywi1w"
                                      >
                                        {candidate.name} ·{" "}
                                        {Math.round(candidate.similarity * 100)}
                                        %
                                      </Badge>
                                    ))
                                : null}
                            </div>
                          </div>
                        ) : null}

                        {capture.diagnostics?.ocr ? (
                          <div className="space-y-1" data-oid="__hw.u_">
                            <p
                              className="text-xs uppercase tracking-wide text-muted-foreground"
                              data-oid="64xew0h"
                            >
                              OCR
                            </p>
                            <p
                              className="text-xs text-muted-foreground"
                              data-oid="fopx_1z"
                            >
                              {capture.diagnostics.ocr.attempted
                                ? `OCR ${formatDuration(capture.diagnostics.ocr.durationMs) ?? "n/a"}`
                                : "OCR not attempted"}
                            </p>
                            {capture.diagnostics.ocr.candidates.length ? (
                              <div
                                className="flex flex-wrap gap-2"
                                data-oid="ywka8p1"
                              >
                                {capture.diagnostics.ocr.candidates
                                  .slice(0, 3)
                                  .map((candidate, index) => (
                                    <Badge
                                      key={`${candidate.text}-${index}`}
                                      variant="outline"
                                      data-oid="-l_q04a"
                                    >
                                      {candidate.text} ·{" "}
                                      {Math.round(candidate.confidence)}
                                    </Badge>
                                  ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}

                        {capture.diagnostics?.attempts?.length ? (
                          <div className="space-y-1" data-oid="d_utktu">
                            <p
                              className="text-xs uppercase tracking-wide text-muted-foreground"
                              data-oid="dnxwiv:"
                            >
                              Variant attempts
                            </p>
                            <div
                              className="space-y-1 text-xs text-muted-foreground"
                              data-oid="aaavy7j"
                            >
                              {capture.diagnostics.attempts
                                .slice(0, 4)
                                .map((attempt) => (
                                  <p
                                    key={`${capture.id}-${attempt.variant}`}
                                    data-oid="r98oskr"
                                  >
                                    {attempt.variant} · threshold{" "}
                                    {attempt.threshold} · shortlist{" "}
                                    {attempt.shortlistSize} · hash{" "}
                                    {formatDuration(attempt.hashMs) ?? "n/a"}
                                  </p>
                                ))}
                            </div>
                          </div>
                        ) : null}

                        {capture.diagnostics?.rejectedNearMisses?.length ? (
                          <div className="space-y-1" data-oid=".2u9att">
                            <p
                              className="text-xs uppercase tracking-wide text-muted-foreground"
                              data-oid="fklw0ay"
                            >
                              Near misses
                            </p>
                            <div
                              className="flex flex-wrap gap-2"
                              data-oid="qzyt7wy"
                            >
                              {capture.diagnostics.rejectedNearMisses.map(
                                (candidate) => (
                                  <Badge
                                    key={`${candidate.tcg}:${candidate.externalId}`}
                                    variant="outline"
                                    data-oid="jzd8ex:"
                                  >
                                    {candidate.name} · {candidate.distance} ·{" "}
                                    {Math.round(candidate.confidence * 100)}%
                                  </Badge>
                                ),
                              )}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground" data-oid="4teyp.s">
                {debugCapturesError ??
                  "Turn on Save Debug Capture and run a scan to start collecting samples."}
              </p>
            )}
          </div>

          {debugCapturesError && debugCaptures.length > 0 && (
            <div
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              data-oid="r1.719s"
            >
              {debugCapturesError}
            </div>
          )}

          {scanError && (
            <div
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              data-oid="1ytr-9o"
            >
              {scanError}
            </div>
          )}

          {debugCaptureError && (
            <div
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              data-oid="l534gkl"
            >
              {debugCaptureError}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden" data-oid="72j0pz8">
        <CardHeader className="border-b" data-oid="1lndgrv">
          <CardTitle className="flex items-center gap-2" data-oid="b3ehj_a">
            <Sparkles className="h-5 w-5" data-oid="w5md68-" />
            Scan Results
          </CardTitle>
          <CardDescription data-oid="05rhy69">
            Best match first, followed by alternate candidates from the selected
            recognition engine. Review the exact printing before adding it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 p-6" data-oid="k4b:av_">
          {!result && !isScanning ? (
            <div
              className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed bg-muted/20 p-8 text-center"
              data-oid="j2uxdtu"
            >
              <div className="space-y-3" data-oid="7u0rhby">
                <Target
                  className="mx-auto h-10 w-10 text-muted-foreground"
                  data-oid="ynogg7a"
                />
                <div className="space-y-1" data-oid="o6xtfdh">
                  <p className="font-medium" data-oid="s6tf2sr">
                    Ready to scan
                  </p>
                  <p
                    className="max-w-xl text-sm text-muted-foreground"
                    data-oid="6ng4t5z"
                  >
                    Choose a card photo and processing mode, then scan it. You
                    can adjust its outline before trying the match again.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {isScanning ? (
            <div
              className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed bg-muted/20 p-8 text-center"
              data-oid="e950jsi"
            >
              <div className="space-y-3" data-oid="4zf8506">
                <Loader2
                  className="mx-auto h-10 w-10 animate-spin text-muted-foreground"
                  data-oid="a70uv1z"
                />
                <div className="space-y-1" data-oid="yd7:l71">
                  <p className="font-medium" data-oid="dob_4l8">
                    Computing match candidates
                  </p>
                  <p
                    className="text-sm text-muted-foreground"
                    data-oid="_xyyqiu"
                  >
                    Preparing the card outline and comparing its crop with the
                    selected recognition index.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {!isScanning && result && bestMatch && (
            <section className="space-y-4" data-oid="m54so8o">
              <div
                className="flex flex-wrap items-center gap-2"
                data-oid="7rdterb"
              >
                <Badge
                  className={cn("border", confidenceTone(bestMatch.confidence))}
                  data-oid="gr8d::3"
                >
                  {formatConfidence(bestMatch.confidence)} match score
                </Badge>
                <Badge variant="outline" data-oid=".u4yp8g">
                  {gameLabel(bestMatch.tcg)}
                </Badge>
                <Badge variant="outline" data-oid="om7_npv">
                  Distance {bestMatch.distance}
                </Badge>
                {scanMeta?.perspectiveCorrected ? (
                  <Badge variant="secondary" data-oid=":queaa3">
                    Perspective corrected
                  </Badge>
                ) : null}
                {formatQuality(scanMeta?.quality) ? (
                  <Badge variant="secondary" data-oid="48o0rkx">
                    Quality {formatQuality(scanMeta?.quality)}
                  </Badge>
                ) : null}
                {isResolvingCards && (
                  <Badge variant="secondary" data-oid="dumky8h">
                    Refreshing card details…
                  </Badge>
                )}
              </div>

              <div
                className="space-y-5 rounded-2xl border bg-muted/20 p-4"
                data-oid="h47a2qs"
              >
                <div className="grid grid-cols-2 gap-3 sm:gap-5">
                  <figure className="space-y-2">
                    <figcaption className="text-sm font-medium text-muted-foreground">
                      Captured Card
                    </figcaption>
                    <div className="aspect-[5/7] overflow-hidden rounded-xl border bg-background">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt="Captured card"
                          className="h-full w-full object-contain p-2"
                        />
                      ) : null}
                    </div>
                  </figure>
                  <figure className="space-y-2">
                    <figcaption className="text-sm font-medium text-muted-foreground">
                      Catalog Match
                    </figcaption>
                    <div className="aspect-[5/7] overflow-hidden rounded-xl border bg-background">
                      <img
                        src={
                          bestMatchCard?.imageUrlSmall ??
                          bestMatchCard?.imageUrl ??
                          getCardBackImage(bestMatch.tcg)
                        }
                        alt={bestMatch.name}
                        className="h-full w-full object-contain p-2"
                        data-oid="3i.wxyj"
                      />
                    </div>
                  </figure>
                </div>
                <div className="space-y-3" data-oid=":2v_pf0">
                  <div data-oid="-7-v20c">
                    <p
                      className="text-sm font-medium text-muted-foreground"
                      data-oid="3ts4mtk"
                    >
                      Best Match
                    </p>
                    <h2
                      className="text-2xl font-heading font-semibold"
                      data-oid="xllop8v"
                    >
                      {bestMatchCard?.name ?? bestMatch.name}
                    </h2>
                    <p
                      className="text-sm text-muted-foreground"
                      data-oid="271t8ya"
                    >
                      {bestMatchCard?.setName ??
                        bestMatch.setName ??
                        bestMatch.setCode ??
                        "Set unknown"}
                      {bestMatch.rarity ? ` • ${bestMatch.rarity}` : ""}
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2" data-oid="ldw-ulb">
                    <ScanFact
                      label="Card ID"
                      value={bestMatch.externalId}
                      data-oid="88q-57b"
                    />
                    <ScanFact
                      label="Game"
                      value={gameLabel(bestMatch.tcg)}
                      data-oid="3oqevrg"
                    />
                    <ScanFact
                      label="Set Code"
                      value={bestMatch.setCode ?? "N/A"}
                      data-oid="7-y9f5j"
                    />

                    <ScanFact
                      label="Match Score"
                      value={formatConfidence(bestMatch.confidence)}
                      data-oid="mb9oh9r"
                    />

                    {scanMeta?.variantUsed ? (
                      <ScanFact
                        label="Scan Variant"
                        value={scanMeta.variantUsed}
                        data-oid="oq5zm2."
                      />
                    ) : null}
                    {scanMeta?.thresholdUsed ? (
                      <ScanFact
                        label="Threshold"
                        value={String(scanMeta.thresholdUsed)}
                        data-oid="pnjrbc0"
                      />
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={openManualMatchSearch}
                >
                  <Search className="h-4 w-4" />
                  Change Match
                </Button>
                <Button type="button" variant="outline" onClick={handleClear}>
                  Discard / Scan Again
                </Button>
                <Button
                  type="button"
                  onClick={() => setMatchConfirmed(true)}
                  disabled={matchConfirmed}
                >
                  <Check className="h-4 w-4" />
                  {matchConfirmed ? "Match Kept" : "Keep Match"}
                </Button>
              </div>

              {matchConfirmed ? (
                <AddScanMatchToCollection
                  match={bestMatch}
                  card={bestMatchCard}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Confirm the match before adding it to a binder.
                </p>
              )}
            </section>
          )}

          {!isScanning && result && !bestMatch && (
            <div
              className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
              data-oid="6v3-x69"
            >
              <div className="flex items-start gap-3" data-oid="qm:3_xw">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0"
                  data-oid="mhr.-4."
                />
                <div className="space-y-3" data-oid="dc18rk5">
                  <p className="font-medium" data-oid="dityhqv">
                    No confident match yet
                  </p>
                  <p className="mt-1 text-sm" data-oid="1-0mo_l">
                    The current upload did not land under the confidence
                    threshold. Search the catalog directly or try a tighter
                    crop, flatter angle, or specific game.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={openManualMatchSearch}
                    >
                      <Search className="h-4 w-4" />
                      Find Match
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleClear}
                    >
                      Discard / Scan Again
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {!isScanning && otherCandidates.length > 0 && (
            <section className="space-y-3" data-oid="3lym7:_">
              <div data-oid="imhvb7w">
                <h3
                  className="text-lg font-heading font-semibold"
                  data-oid="cov_36d"
                >
                  Alternate Candidates
                </h3>
                <p className="text-sm text-muted-foreground" data-oid="wox9nc-">
                  Useful when the top match is close but not definitive.
                </p>
              </div>
              <div className="grid gap-4 lg:grid-cols-2" data-oid="4xeooof">
                {otherCandidates.map((candidate) => {
                  const candidateCard = resolvedCards[resultKey(candidate)];
                  const imageSrc =
                    candidateCard?.imageUrlSmall ??
                    candidateCard?.imageUrl ??
                    getCardBackImage(candidate.tcg);

                  return (
                    <div
                      key={resultKey(candidate)}
                      className="flex gap-4 rounded-xl border bg-background p-3"
                      data-oid="xyqnj_h"
                    >
                      <div
                        className="h-32 w-24 shrink-0 overflow-hidden rounded-lg border bg-muted/30"
                        data-oid="b1w2m:t"
                      >
                        <img
                          src={imageSrc}
                          alt={candidate.name}
                          className="h-full w-full object-cover"
                          data-oid="4y9v7wc"
                        />
                      </div>
                      <div className="min-w-0 space-y-2" data-oid="84-pd48">
                        <div
                          className="flex flex-wrap items-center gap-2"
                          data-oid="196b7-9"
                        >
                          <Badge variant="outline" data-oid="s6q_2-d">
                            {gameLabel(candidate.tcg)}
                          </Badge>
                          <Badge
                            className={cn(
                              "border",
                              confidenceTone(candidate.confidence),
                            )}
                            data-oid="00qykdu"
                          >
                            {formatConfidence(candidate.confidence)}
                          </Badge>
                        </div>
                        <div data-oid="i8r0ii3">
                          <p
                            className="truncate font-semibold"
                            data-oid="cljrk0b"
                          >
                            {candidateCard?.name ?? candidate.name}
                          </p>
                          <p
                            className="text-sm text-muted-foreground"
                            data-oid="pa576m3"
                          >
                            {candidateCard?.setName ??
                              candidate.setName ??
                              candidate.setCode ??
                              "Set unknown"}
                          </p>
                        </div>
                        <p
                          className="text-xs text-muted-foreground"
                          data-oid=".lantkk"
                        >
                          Distance {candidate.distance}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </CardContent>
      </Card>

      <Dialog open={manualSearchOpen} onOpenChange={setManualSearchOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Find or change the catalog match</DialogTitle>
            <DialogDescription>
              Compare the captured card with catalog results, then choose the
              exact printing you meant to scan.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 md:grid-cols-[180px_1fr]">
            <figure className="space-y-2">
              <figcaption className="text-sm font-medium text-muted-foreground">
                Captured Card
              </figcaption>
              <div className="aspect-[5/7] overflow-hidden rounded-xl border bg-muted/20">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Captured card reference"
                    className="h-full w-full object-contain p-2"
                  />
                ) : null}
              </div>
            </figure>

            <div className="space-y-4">
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleManualSearch();
                }}
              >
                <Input
                  value={manualSearchQuery}
                  onChange={(event) => setManualSearchQuery(event.target.value)}
                  placeholder="Card name, number, or set"
                  autoFocus
                />
                <Button type="submit" disabled={isSearchingManually}>
                  {isSearchingManually ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Search
                </Button>
              </form>

              {manualSearchError ? (
                <p className="text-sm text-rose-700">{manualSearchError}</p>
              ) : null}

              <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
                {manualSearchResults.map((card) => (
                  <button
                    key={`${card.tcg}:${card.id}`}
                    type="button"
                    onClick={() => handleManualMatchSelected(card)}
                    className="flex w-full items-center gap-3 rounded-xl border bg-background p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <img
                      src={
                        card.imageUrlSmall ??
                        card.imageUrl ??
                        getCardBackImage(card.tcg)
                      }
                      alt=""
                      className="h-24 w-16 shrink-0 rounded-md object-contain"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {card.name}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {card.setName ?? card.setCode ?? "Set unknown"}
                        {card.collectorNumber
                          ? ` • ${card.collectorNumber}`
                          : ""}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {gameLabel(card.tcg)}
                      </span>
                    </span>
                    <span className="text-sm font-medium text-primary">
                      Use
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScanFact({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-lg border bg-background px-3 py-2"
      data-oid=":iio_.w"
    >
      <p
        className="text-xs uppercase tracking-wide text-muted-foreground"
        data-oid="b6c130m"
      >
        {label}
      </p>
      <p className="mt-1 text-sm font-medium" data-oid="b_hp1tg">
        {value}
      </p>
    </div>
  );
}

/**
 * Save a confirmed scan match into one of the user's binders. Mirrors the
 * add-to-binder flow in card-preview so a scanned card can actually be logged.
 */
function AddScanMatchToCollection({
  match,
  card,
}: {
  match: CardScanMatch;
  card: CardType | null;
}) {
  const { token, isAuthenticated } = useAuthStore(
    useShallow((state) => ({
      token: state.token,
      isAuthenticated: state.isAuthenticated,
    })),
  );
  const { collections, fetchCollections, hasFetched, isLoading } =
    useCollectionsStore(
      useShallow((state) => ({
        collections: state.collections,
        fetchCollections: state.fetchCollections,
        hasFetched: state.hasFetched,
        isLoading: state.isLoading,
      })),
    );

  const savedIntake = useSavedScanIntake();
  const features = useServerFeatures();
  const savingRef = useRef(false);
  const [binderId, setBinderId] = useState("");
  const [status, setStatus] = useState<
    "idle" | "pending" | "success" | "error"
  >("idle");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated && token && !hasFetched && !isLoading) {
      void fetchCollections(token);
    }
  }, [isAuthenticated, token, hasFetched, isLoading, fetchCollections]);

  useEffect(() => {
    if (!collections.length) {
      setBinderId("");
      return;
    }
    if (!binderId || !collections.some((b) => b.id === binderId)) {
      setBinderId(collections[0].id);
    }
  }, [collections, binderId]);

  // Reset transient status when the scanned card changes.
  useEffect(() => {
    setStatus("idle");
    setMessage(null);
  }, [match.tcg, match.externalId]);

  if (!isAuthenticated) {
    return (
      <p className="text-sm text-muted-foreground">
        Sign in to add this card to your collection.
      </p>
    );
  }

  const showEmptyBinders = hasFetched && collections.length === 0;

  const handleAdd = async () => {
    if (!token || !binderId || savingRef.current) return;
    savingRef.current = true;
    setStatus("pending");
    setMessage(null);
    try {
      if (features.atomicIntake !== true)
        throw new Error(
          "Saving reviewed cards requires an updated Convex server with atomic intake.",
        );
      // A completed receipt starts a new operation only after this explicit add.
      if (savedIntake?.receipt) finishIntakeDraft(QUICK_SCAN_INTAKE_KEY);
      const draft = prepareIntakeDraft(QUICK_SCAN_INTAKE_KEY, {
        collectionId: binderId,
        request: {
          operationId: crypto.randomUUID(),
          source: "scanner",
          rows: [
            {
              rowId: crypto.randomUUID(),
              cardId: card?.id ?? match.externalId,
              quantity: 1,
              cardData: {
                name: card?.name ?? match.name,
                tcg: match.tcg,
                externalId: match.externalId,
                setCode: card?.setCode ?? match.setCode ?? undefined,
                setName: card?.setName ?? match.setName ?? undefined,
                rarity: card?.rarity ?? match.rarity ?? undefined,
                imageUrl: card?.imageUrl ?? match.imageUrl ?? undefined,
                imageUrlSmall: card?.imageUrlSmall ?? undefined,
              },
            },
          ],
        },
      });
      const receipt = await submitIntakeDraft(
        token,
        QUICK_SCAN_INTAKE_KEY,
        draft,
      );
      setStatus("success");
      setMessage(
        `${receipt.entryIds.length} physical copy saved to the original destination.`,
      );
    } catch (error) {
      setStatus("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to add card to your collection. The original request is saved for recovery.",
      );
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-background p-4 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-1.5">
        <Label htmlFor="scan-add-binder">Add to binder</Label>
        {showEmptyBinders ? (
          <p className="text-sm text-muted-foreground">
            You don&apos;t have any binders yet. Create one on the Collections
            page first.
          </p>
        ) : (
          <Select
            value={binderId}
            onValueChange={setBinderId}
            disabled={
              !collections.length ||
              status === "pending" ||
              Boolean(savedIntake && !savedIntake.receipt)
            }
          >
            <SelectTrigger id="scan-add-binder" className="sm:max-w-xs">
              <SelectValue placeholder="Select a binder" />
            </SelectTrigger>
            <SelectContent>
              {collections.map((binder) => (
                <SelectItem key={binder.id} value={binder.id}>
                  {binder.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {message ? (
          <p
            className={cn(
              "text-sm",
              status === "error" ? "text-destructive" : "text-green-600",
            )}
          >
            {message}
          </p>
        ) : null}
      </div>
      <Button
        onClick={handleAdd}
        disabled={
          showEmptyBinders || !binderId || status === "pending" || isLoading
        }
      >
        {status === "pending"
          ? "Saving…"
          : savedIntake && !savedIntake.receipt
            ? "Recover original card save"
            : savedIntake?.receipt
              ? "Add another physical copy"
              : "Add to collection"}
      </Button>
    </div>
  );
}
