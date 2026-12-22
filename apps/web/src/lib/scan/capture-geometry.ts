import type { CardGeometryResponse } from "@tcg/api-types";
import type { VideoQuad } from "./scan-types";

export type ScannerEngine = "precision" | "local" | "embedding" | "phash";

export function initialScannerEngine(
  saved: string | null,
  connected: boolean,
): ScannerEngine {
  if (!connected) return "local";
  return saved === "local" ||
    saved === "embedding" ||
    saved === "phash" ||
    saved === "precision"
    ? saved
    : "precision";
}

export class CaptureCancelledError extends Error {
  constructor() {
    super("The capture changed before its outline was ready.");
    this.name = "CaptureCancelledError";
  }
}

export interface CaptureRequest {
  signal: AbortSignal;
  current(): boolean;
  assertCurrent(): void;
}

/** A source revision protects manual edits and A → B → A captures, not just fetch. */
export class CaptureGeneration {
  private revision = 0;
  private controller: AbortController | null = null;

  invalidate() {
    this.revision++;
    this.controller?.abort(new CaptureCancelledError());
    this.controller = null;
  }

  begin(sessionCurrent: () => boolean = () => true): CaptureRequest {
    this.invalidate();
    const revision = this.revision;
    const controller = new AbortController();
    this.controller = controller;
    const current = () =>
      revision === this.revision &&
      !controller.signal.aborted &&
      sessionCurrent();
    return {
      signal: controller.signal,
      current,
      assertCurrent() {
        if (!current()) throw new CaptureCancelledError();
      },
    };
  }
}

export interface CaptureGeometry {
  quads: VideoQuad[];
  provider: "precision" | "local";
  notice: string;
}

/** Only final captures call this. Local-only and demo modes never invoke server(). */
export async function resolveCaptureGeometry(options: {
  engine: ScannerEngine;
  connected: boolean;
  demo: boolean;
  available: boolean;
  width: number;
  height: number;
  request: CaptureRequest;
  server(): Promise<CardGeometryResponse>;
  local(): Promise<VideoQuad[]>;
}): Promise<CaptureGeometry> {
  const { request } = options;
  request.assertCurrent();
  const mayUpload =
    options.engine !== "local" && options.connected && !options.demo;
  let notice =
    "On-device outline. Check the corners before accepting the card.";
  if (mayUpload) {
    notice =
      "Precision outlines are unavailable. Using the on-device or manual outline; check its corners.";
    if (options.available) {
      try {
        const result = await options.server();
        request.assertCurrent();
        if (
          result.image.width !== options.width ||
          result.image.height !== options.height
        ) {
          throw new Error(
            "Outline coordinates do not match this captured photo.",
          );
        }
        if (result.detections.length) {
          return {
            quads: result.detections.map(
              (detection) =>
                detection.quad.map((point) => ({
                  x: point.x * options.width,
                  y: point.y * options.height,
                })) as VideoQuad,
            ),
            provider: "precision",
            notice:
              "Precision outline applied. Check the corners and printed orientation before accepting the card.",
          };
        }
        notice =
          "Precision found no card. Using the on-device or manual outline; check its corners.";
      } catch (error) {
        request.assertCurrent();
        notice =
          error instanceof Error && error.name === "GeometryTimeoutError"
            ? "Precision outlines timed out. Using the on-device or manual outline; check its corners."
            : "Precision outlines could not be applied. Using the on-device or manual outline; check its corners.";
      }
    }
  }
  const quads = await options.local();
  request.assertCurrent();
  return { quads, provider: "local", notice };
}

export interface LocalOutlines {
  quads: VideoQuad[];
  /** Why there is no detected card, or null when at least one was found. */
  problem: "none" | "unavailable" | null;
}

/**
 * Outlines found on this device. A page with no detected card stays empty
 * rather than showing a grid of cards that are not there; a single card gets
 * one box to drag into place, which the caller must not recognize unseen.
 */
export async function localCardOutlines(options: {
  page: boolean;
  request: CaptureRequest;
  detect(): Promise<VideoQuad[]>;
  manualBox(): VideoQuad;
}): Promise<LocalOutlines> {
  let problem: LocalOutlines["problem"] = "none";
  try {
    const quads = await options.detect();
    options.request.assertCurrent();
    if (quads.length) return { quads, problem: null };
  } catch {
    options.request.assertCurrent();
    problem = "unavailable";
  }
  return { quads: options.page ? [] : [options.manualBox()], problem };
}

export function quadArea(quad: VideoQuad): number {
  return (
    Math.abs(
      quad.reduce((area, point, index) => {
        const next = quad[(index + 1) % 4];
        return area + point.x * next.y - next.x * point.y;
      }, 0),
    ) / 2
  );
}
