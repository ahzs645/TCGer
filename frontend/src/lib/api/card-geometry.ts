import {
  CARD_GEOMETRY_MAX_IMAGE_BYTES,
  cardGeometryAvailabilitySchema,
  cardGeometryResponseSchema,
  type CardGeometryAvailability,
  type CardGeometryResponse,
} from "@tcg/api-types";
import { API_BASE_URL } from "./base-url";
import { sessionFetch } from "./session-fetch";

export class GeometryTimeoutError extends Error {
  constructor() {
    super("The precision outline service took too long.");
    this.name = "GeometryTimeoutError";
  }
}

/** Bound both the HTTP request and body decoding, including a stalled transport. */
async function withDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parent?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new GeometryTimeoutError()),
    timeoutMs,
  );
  let rejectAborted: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    rejectAborted = () =>
      reject(
        controller.signal.reason ?? new DOMException("Cancelled", "AbortError"),
      );
    if (controller.signal.aborted) rejectAborted();
    else
      controller.signal.addEventListener("abort", rejectAborted, {
        once: true,
      });
  });
  try {
    if (controller.signal.aborted) return await interrupted;
    return await Promise.race([operation(controller.signal), interrupted]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectAborted);
  }
}

function assertRealAccount(token: string) {
  if (!token || token.startsWith("demo-")) {
    throw new Error("Precision outlines require a connected account.");
  }
}

/** sessionFetch also rejects responses after logout, account or server changes. */
export function createCardGeometryClient(fetcher: typeof fetch = sessionFetch) {
  const endpoint = `${API_BASE_URL}/cards/scan/geometry`;
  return {
    async availability(options: {
      token: string;
      signal?: AbortSignal;
      timeoutMs?: number;
    }): Promise<CardGeometryAvailability> {
      assertRealAccount(options.token);
      return withDeadline(
        async (signal) => {
          const response = await fetcher(endpoint, {
            headers: { Authorization: `Bearer ${options.token}` },
            signal,
          });
          if (!response.ok)
            throw new Error(
              "Precision outlines are unavailable on this server.",
            );
          return cardGeometryAvailabilitySchema.parse(await response.json());
        },
        options.timeoutMs ?? 5_000,
        options.signal,
      );
    },
    async detect(options: {
      token: string;
      image: Blob;
      signal?: AbortSignal;
      timeoutMs?: number;
    }): Promise<CardGeometryResponse> {
      assertRealAccount(options.token);
      if (
        !options.image.size ||
        options.image.size > CARD_GEOMETRY_MAX_IMAGE_BYTES
      ) {
        throw new Error(
          "The scanner photo exceeds the precision service image limit.",
        );
      }
      const body = new FormData();
      body.append("image", options.image, "capture.jpg");
      return withDeadline(
        async (signal) => {
          const response = await fetcher(endpoint, {
            method: "POST",
            headers: { Authorization: `Bearer ${options.token}` },
            body,
            signal,
          });
          if (!response.ok)
            throw new Error(
              "Precision outlines are unavailable on this server.",
            );
          // The endpoint returns the versioned contract directly, without an envelope.
          return cardGeometryResponseSchema.parse(await response.json());
        },
        options.timeoutMs ?? 45_000,
        options.signal,
      );
    },
  };
}

export const cardGeometryClient = createCardGeometryClient();
