import express from 'express';
import type { Server } from 'node:http';
import sharp from 'sharp';
import contracts from '../../../../../mobile-parity/api-contracts/interactions.json';
import { CARD_GEOMETRY_MAX_IMAGE_BYTES } from '@tcg/api-types';

jest.mock('../../modules/card-scan/card-geometry.service', () => ({
  ...jest.requireActual('../../modules/card-scan/card-geometry.service'),
  cardGeometryService: { availability: jest.fn(), infer: jest.fn() },
}));
import { cardGeometryService } from '../../modules/card-scan/card-geometry.service';
import { cardGeometryRouter } from './card-geometry.router';

const fixture = contracts.interactions.find(item => item.id === 'geometry.refine.success') as any;
const bytes = Buffer.from(fixture.request.multipart.image.base64, 'base64');
let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express();
  // Authentication itself is exercised through the shared provider contracts.
  app.use('/cards/scan/geometry', cardGeometryRouter);
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/cards/scan/geometry`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
beforeEach(() => { jest.clearAllMocks(); jest.mocked(cardGeometryService.infer).mockResolvedValue(fixture.response.body); });
function form(input = bytes, field = 'image') {
  const value = new FormData();
  value.append(field, new Blob([Uint8Array.from(input)], { type: 'image/png' }), 'capture.jpg');
  return value;
}
async function post(body: FormData) { return fetch(origin, { method: 'POST', body }); }

test('accepts exactly one in-memory image and returns the unwrapped geometry contract', async () => {
  const response = await post(form());
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual(fixture.response.body);
  expect(cardGeometryService.infer).toHaveBeenCalledWith(bytes, 'application/octet-stream', expect.any(AbortSignal));
});

test('rejects missing, extra and wrongly named multipart fields before inference', async () => {
  const extra = form(); extra.append('unused', 'field');
  const duplicate = form(); duplicate.append('image', new Blob([bytes]), 'second.png');
  for (const body of [new FormData(), form(bytes, 'wrong'), extra, duplicate]) {
    const response = await post(body);
    expect(response.status).toBe(400);
  }
  expect(cardGeometryService.infer).not.toHaveBeenCalled();
});

test('rejects undecodable and oversized images without contacting inference', async () => {
  expect((await post(form(Buffer.from('not an image')))).status).toBe(413);
  const large = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: 'black' } }).png().toBuffer();
  expect((await post(form(large))).status).toBe(413);
  expect((await post(form(Buffer.alloc(CARD_GEOMETRY_MAX_IMAGE_BYTES + 1)))).status).toBe(413);
  expect(cardGeometryService.infer).not.toHaveBeenCalled();
});
