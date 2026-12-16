import {
  CARD_GEOMETRY_MAX_IMAGE_BYTES,
  CARD_GEOMETRY_PIPELINE,
  cardGeometryResponseSchema,
  type CardGeometryAvailability,
  type CardGeometryResponse,
} from '@tcg/api-types';

import { env } from '../../config/env';

const MAX_RESPONSE_BYTES = 256 * 1024;

export class CardGeometryServiceError extends Error {
  constructor(readonly statusCode: 400 | 413 | 502 | 503 | 504, message: string) {
    super(message);
    this.name = 'CardGeometryServiceError';
  }
}

interface GeometryServiceConfig {
  url?: string;
  token?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Internal service transport. User credentials and capture bytes are never logged. */
export class CardGeometryService {
  private readonly root: string | null;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly config: GeometryServiceConfig) {
    const parsed = config.url ? new URL(config.url) : null;
    if (parsed && (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash)) {
      throw new Error('CARD_GEOMETRY_URL must be an HTTP service URL without credentials, query or fragment.');
    }
    this.root = parsed?.href.replace(/\/$/, '') ?? null;
    this.fetchImpl = config.fetch ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 45_000;
  }

  async availability(): Promise<CardGeometryAvailability> {
    if (!this.root) return { available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'not_configured' };
    try {
      const result = await this.request('/healthz', undefined, 'application/octet-stream', undefined, 2500);
      const payload = result.data as Record<string, unknown> | null;
      if (result.status === 200 && payload?.ready === true && payload?.pipeline === CARD_GEOMETRY_PIPELINE) {
        return { available: true, pipeline: CARD_GEOMETRY_PIPELINE };
      }
      return { available: false, pipeline: CARD_GEOMETRY_PIPELINE,
        reason: payload?.state === 'starting' || payload?.status === 'starting' ? 'starting' : 'unavailable' };
    } catch {
      return { available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'unavailable' };
    }
  }

  async infer(image: Buffer, mimeType: string, signal?: AbortSignal): Promise<CardGeometryResponse> {
    if (!this.root) throw new CardGeometryServiceError(503, 'Precision outlines are not configured on this server.');
    if (!image.length) throw new CardGeometryServiceError(400, 'An image is required.');
    if (image.length > CARD_GEOMETRY_MAX_IMAGE_BYTES) throw new CardGeometryServiceError(413, 'The image exceeds the 10 MiB upload limit.');
    const result = await this.request('/v1/geometry', image, mimeType, signal, this.timeoutMs);
    if (result.status === 400 || result.status === 413) {
      throw new CardGeometryServiceError(result.status, 'The image cannot be processed by the precision outline service.');
    }
    if (result.status < 200 || result.status >= 300) {
      throw new CardGeometryServiceError(503, 'Precision outlines are unavailable. Use local scanning or try again shortly.');
    }
    const parsed = cardGeometryResponseSchema.safeParse(result.data);
    if (!parsed.success) {
      throw new CardGeometryServiceError(502, 'The precision outline service returned invalid geometry.');
    }
    return parsed.data;
  }

  private async request(path: string, image: Buffer | undefined, mimeType: string, signal: AbortSignal | undefined, timeoutMs: number) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.root}${path}`, {
        method: image ? 'POST' : 'GET',
        headers: {
          Accept: 'application/json',
          ...(image ? { 'Content-Type': mimeType } : {}),
          ...(this.config.token ? { Authorization: `Bearer ${this.config.token}` } : {}),
        },
        body: image ? Uint8Array.from(image) : undefined,
        redirect: 'error',
        signal: controller.signal,
      });
      if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
        await response.body?.cancel();
        throw new CardGeometryServiceError(502, 'The precision outline response exceeded its limit.');
      }
      const reader = response.body?.getReader();
      if (!reader) throw new CardGeometryServiceError(502, 'The precision outline response was empty.');
      let length = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new CardGeometryServiceError(502, 'The precision outline response exceeded its limit.');
        }
        chunks.push(value);
      }
      let data: unknown;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { throw new CardGeometryServiceError(502, 'The precision outline response was not valid JSON.'); }
      return { status: response.status, data };
    } catch (error) {
      if (error instanceof CardGeometryServiceError) throw error;
      if (controller.signal.aborted) throw new CardGeometryServiceError(504, 'The precision outline request timed out or was cancelled.');
      throw new CardGeometryServiceError(503, 'The precision outline service is unavailable.');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
}

export const cardGeometryService = new CardGeometryService({
  url: env.CARD_GEOMETRY_URL,
  token: env.CARD_GEOMETRY_SERVICE_TOKEN,
  timeoutMs: env.CARD_GEOMETRY_TIMEOUT_MS,
});
