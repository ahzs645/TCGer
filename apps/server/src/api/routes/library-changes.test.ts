import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Request, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { registerLibraryChanges } from './library-changes';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, res: Response, next: NextFunction) => {
    if (!(req as AuthRequest).user) return res.sendStatus(401);
    next();
  },
}));

const app = express();
app.use((req, _res, next) => {
  const id = req.header('authorization');
  if (id) Object.assign(req, { user: { id } });
  next();
});
registerLibraryChanges(app);
app.patch('/collections/:id', (req, res) => res.sendStatus(req.params.id === 'invalid' ? 409 : 204));
app.post('/wishlists', (_req, res) => res.sendStatus(201));
const server = app.listen(0, '127.0.0.1');
beforeAll(async () => {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

function request(user: string, path: string, method = 'GET', signal?: AbortSignal) {
  return fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + path,
    { headers: { Authorization: user }, method, signal });
}
const path = '/users/me/library-changes';
async function cursor(user: string, since?: string, signal?: AbortSignal) {
  const response = await request(user, path + (since ? '?since=' + since : ''), 'GET', signal);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body = await response.json() as { cursor: string };
  expect(Object.keys(body)).toEqual(['cursor']);
  return body.cursor;
}

test('rejects missing credentials, malformed and duplicated cursor parameters', async () => {
  expect((await request('', path)).status).toBe(401);
  expect((await request('A', path + '?since=no')).status).toBe(400);
  const key = await cursor('A');
  expect((await request('A', path + '?since=' + key + '&since=' + key)).status).toBe(400);
});

test('only successful writes from the same account release all waiting readers', async () => {
  const previous = await cursor('B');
  const other = await cursor('C');
  expect(other).not.toEqual(previous);
  const pending = [cursor('B', previous), cursor('B', previous)];
  await request('C', '/collections/book', 'PATCH');
  await request('B', '/collections/invalid', 'PATCH');
  expect(await cursor('B')).toBe(previous);
  expect(await cursor('C', other)).not.toBe(other);
  await request('B', '/wishlists', 'POST');
  const current = await cursor('B');
  expect(current).not.toBe(previous);
  expect(await Promise.all(pending)).toEqual([current, current]);
  expect(await cursor('B', previous)).toBe(current);
});

test('a cancelled reader releases its slot without changing the cursor', async () => {
  const previous = await cursor('D');
  const stop = new AbortController();
  const pending = Array.from({length: 8}, () =>
    request('D', path + '?since=' + previous, 'GET', stop.signal).catch(() => null));
  try {
    for (let i = 0; i < 50; i++) {
      if ((await request('D', path)).status === 429) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect((await request('D', path)).status).toBe(429);
  } finally {
    stop.abort();
    await Promise.all(pending);
  }
  for (let i = 0; i < 50; i++) {
    if ((await request('D', path)).status === 200) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  expect(await cursor('D')).toBe(previous);
});
