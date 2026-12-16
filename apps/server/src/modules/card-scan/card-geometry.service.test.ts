import {
  CARD_GEOMETRY_MAX_IMAGE_BYTES,
  CARD_GEOMETRY_PIPELINE,
  cardGeometryResponseSchema,
} from '@tcg/api-types';
import contracts from '../../../../../mobile-parity/api-contracts/interactions.json';
import { CardGeometryService } from './card-geometry.service';

const fixture = () => structuredClone(contracts.interactions.find(item => item.id === 'geometry.refine.success')!.response.body) as any;
const image = Buffer.from('synthetic test image');
const makeFetch = (response: () => Response) => jest.fn(async (_input: Parameters<typeof fetch>[0], _init?: RequestInit) => response());

describe('CardGeometryService', () => {
  test('unconfigured services never send a request', async () => {
    const request = makeFetch(() => Response.json({}));
    const service = new CardGeometryService({ fetch: request });
    await expect(service.availability()).resolves.toEqual({ available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'not_configured' });
    await expect(service.infer(image, 'image/jpeg')).rejects.toMatchObject({ statusCode: 503 });
    expect(request).not.toHaveBeenCalled();
  });

  test('only the internal token reaches the pinned service and valid outside-image corners survive', async () => {
    const request = makeFetch(() => Response.json(fixture()));
    const service = new CardGeometryService({ url: 'http://geometry.internal:8080/', token: 'internal-service-token', fetch: request });
    await expect(service.infer(image, 'image/jpeg')).resolves.toEqual(fixture());
    expect(request).toHaveBeenCalledWith('http://geometry.internal:8080/v1/geometry', expect.objectContaining({
      method: 'POST', redirect: 'error', body: Uint8Array.from(image),
      headers: { Accept: 'application/json', 'Content-Type': 'image/jpeg', Authorization: 'Bearer internal-service-token' },
    }));
  });

  test.each([
    [200, { ready: true, pipeline: CARD_GEOMETRY_PIPELINE }, { available: true, pipeline: CARD_GEOMETRY_PIPELINE }],
    [503, { status: 'starting', pipeline: CARD_GEOMETRY_PIPELINE }, { available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'starting' }],
    [200, { ready: false, pipeline: CARD_GEOMETRY_PIPELINE }, { available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'unavailable' }],
    [200, { ready: true, pipeline: 'another-model' }, { available: false, pipeline: CARD_GEOMETRY_PIPELINE, reason: 'unavailable' }],
  ])('checks readiness before a client uploads a capture (%s)', async (status, payload, expected) => {
    const request = makeFetch(() => Response.json(payload, { status: status as number }));
    const service = new CardGeometryService({ url: 'http://geometry.internal', token: 'internal', fetch: request });
    await expect(service.availability()).resolves.toEqual(expected);
    expect(request).toHaveBeenCalledWith('http://geometry.internal/healthz', expect.objectContaining({ method: 'GET', body: undefined, headers: { Accept: 'application/json', Authorization: 'Bearer internal' } }));
  });

  test('rejects unsupported or credential-bearing service URLs', () => {
    for (const url of ['file:///models', 'http://user:password@host', 'https://host?q=token', 'https://host/#token']) {
      expect(() => new CardGeometryService({ url })).toThrow(/service URL/);
    }
  });

  test('rejects empty and oversized inputs before contacting the worker', async () => {
    const request = makeFetch(() => Response.json(fixture()));
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: request });
    await expect(service.infer(Buffer.alloc(0), 'image/jpeg')).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.infer(Buffer.alloc(CARD_GEOMETRY_MAX_IMAGE_BYTES + 1), 'image/jpeg')).rejects.toMatchObject({ statusCode: 413 });
    expect(request).not.toHaveBeenCalled();
  });

  test.each([400, 413, 401, 500, 503])('sanitizes worker errors (%s)', async status => {
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: makeFetch(() => Response.json({ secret: 'private-worker-details' }, { status })) });
    await expect(service.infer(image, 'image/jpeg')).rejects.toMatchObject({ statusCode: [400, 413].includes(status) ? status : 503 });
    await expect(service.infer(image, 'image/jpeg')).rejects.not.toThrow('private-worker-details');
  });

  test('bounds streamed responses even when Content-Length is absent', async () => {
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: makeFetch(() => new Response('x'.repeat(262145))) });
    await expect(service.infer(image, 'image/jpeg')).rejects.toMatchObject({ statusCode: 502 });
  });

  test('rejects malformed JSON rather than accepting arbitrary worker output', async () => {
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: makeFetch(() => new Response('not JSON')) });
    await expect(service.infer(image, 'image/jpeg')).rejects.toMatchObject({ statusCode: 502 });
  });

  test('the timeout remains active while reading the response body', async () => {
    const request = jest.fn(async (_url: unknown, init?: RequestInit) => new Response(new ReadableStream({
      start(controller) { init!.signal!.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true }); },
    }))) as jest.MockedFunction<typeof fetch>;
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: request, timeoutMs: 10 });
    await expect(service.infer(image, 'image/jpeg')).rejects.toMatchObject({ statusCode: 504 });
  });

  test('client cancellation aborts the worker request', async () => {
    const request = jest.fn(async (_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })) as jest.MockedFunction<typeof fetch>;
    const controller = new AbortController();
    const service = new CardGeometryService({ url: 'http://geometry.internal', fetch: request });
    const pending = service.infer(image, 'image/jpeg', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ statusCode: 504 });
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});

describe('shared capture geometry contract', () => {
  test('validates the pipeline and model hashes, image limits, IDs and corner winding', () => {
    expect(cardGeometryResponseSchema.safeParse(fixture()).success).toBe(true);
    const mutations: ((value: any) => void)[] = [
      value => { value.models.proposalSha256 = '0'.repeat(64); },
      value => { value.models.refinerSha256 = '0'.repeat(64); },
      value => { value.pipeline = 'new-unvalidated-pipeline'; },
      value => { value.image = { width: 6000, height: 5000 }; },
      value => { value.detections.push(value.detections[0]); },
      value => { value.detections[0].quad.reverse(); },
      value => { value.detections[0].quad[0].x = -.26; },
      value => { value.detections[0].quad[0] = value.detections[0].quad[1]; },
      value => { value.printedOrientationKnown = true; },
    ];
    for (const mutate of mutations) {
      const value = fixture(); mutate(value);
      expect(cardGeometryResponseSchema.safeParse(value).success).toBe(false);
    }
  });
});
