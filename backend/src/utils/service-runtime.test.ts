import { EventEmitter } from 'node:events';
import * as Effect from 'effect/Effect';
import type { Request, Response } from 'express';
import { collectProviders, operation, parallel, parallelMap, sendRequest, serve, ServiceHttp } from './service-runtime';

function response() { return new EventEmitter() as Response; }

test('a client disconnect interrupts a read and detaches listeners', async () => {
  const res = response();
  let aborted = false;
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const result = serve({ method: 'GET' } as Request, res, operation(signal => new Promise<void>(resolve => {
    signal.addEventListener('abort', () => { aborted = true; resolve(); });
    ready();
  })));
  await started;
  res.emit('close');
  await result;
  expect(aborted).toBe(true);
  expect(res.listenerCount('close')).toBe(0);
});

test('a closed socket neither replays nor cancels a write', async () => {
  const res = response();
  const run = jest.fn(async (signal: AbortSignal) => {
    res.emit('close');
    await Promise.resolve();
    return signal.aborted;
  });
  await serve({ method: 'POST' } as Request, res, operation(run));
  expect(run).toHaveBeenCalledTimes(1);
  expect(await run.mock.results[0].value).toBe(false);
});

test('preserves synchronous and asynchronous errors at Promise boundaries', async () => {
  const error = new Error('failed');
  await expect(serve({ method: 'GET' } as Request, response(), operation(() => { throw error; }))).rejects.toBe(error);
  await expect(parallel([async () => 1, async () => { throw error; }])).rejects.toBe(error);
  await expect(collectProviders([1, 2], id => {
    if (id === 1) throw error;
    return Promise.resolve(id);
  })).resolves.toEqual([{status:'rejected', reason:error},{status:'fulfilled',value:2}]);
});

test('uses bounded concurrency and input order', async () => {
  let count = 0, high = 0;
  const values = await parallelMap([3, 2, 1, 0], async n => {
    high = Math.max(high, ++count);
    await new Promise(resolve => setTimeout(resolve, n));
    count--;
    return n;
  }, 2);
  expect(high).toBe(2);
  expect(values).toEqual([3, 2, 1, 0]);
});

test('HTTP service combines caller cancellation with the fiber signal without retries', async () => {
  const controller = new AbortController();
  const send = jest.fn(async (_input: unknown, init?: RequestInit) => {
    controller.abort();
    expect(init?.signal?.aborted).toBe(true);
    return new globalThis.Response('ok');
  });
  await Effect.runPromise(sendRequest('https://example.test', {signal:controller.signal}).pipe(
    Effect.provideService(ServiceHttp, send),
  ));
  expect(send).toHaveBeenCalledTimes(1);
});
