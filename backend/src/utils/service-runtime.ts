import * as Effect from 'effect/Effect';
import * as Context from 'effect/Context';
import type { Request, Response } from 'express';

export class HttpRequest extends Context.Service<HttpRequest, {
  readonly request: Request;
  readonly response: Response;
}>()('tcger/HttpRequest') {}

export function operation<A>(work: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({ try: work, catch: (cause) => cause });
}

// Keep original Zod/HTTP errors intact at the Express boundary. Only reads are
// interruptible on disconnect. Writes may already be committing a receipt.
export async function serve<A>(
  req: Request, res: Response, program: Effect.Effect<A, unknown, HttpRequest>,
): Promise<void> {
  const controller = new AbortController();
  const onClose = () => { if (!res.writableEnded) controller.abort(); };
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (read) res.once?.('close', onClose);
  try {
    const result = await Effect.runPromise(
      program.pipe(Effect.provideService(HttpRequest, { request: req, response: res }), Effect.result),
      { signal: controller.signal },
    );
    if (result._tag === 'Failure') throw result.failure;
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (read) res.off?.('close', onClose);
  }
}

export const proxy = (url: URL, init: RequestInit) =>
  Effect.flatMap(HttpRequest, ({ response }) => operation(async (signal) => {
    const upstream = await fetch(url, { ...init, signal });
    const body = upstream.status === 204 || upstream.status === 304
      ? undefined : Buffer.from(await upstream.arrayBuffer());
    return { upstream, body, response };
  }));

// Preserve adapter ordering and failed-provider information without aborting
// sibling searches when one provider rejects or throws synchronously.
export function collectProviders<T, A>(inputs: T[], run: (input: T) => Promise<A>) {
  return Effect.runPromise(Effect.forEach(inputs, input =>
    operation(() => run(input)).pipe(Effect.match({
      onSuccess: (value) => ({ status: 'fulfilled' as const, value }),
      onFailure: (reason) => ({ status: 'rejected' as const, reason }),
    })), { concurrency: 'unbounded' }));
}

// Service entry points still expose Promises to Express, Prisma transactions
// and provider SDKs. Carry the original exception back through those contracts.
async function execute<A>(effect: Effect.Effect<A, unknown>): Promise<A> {
  const result = await Effect.runPromise(Effect.result(effect));
  if (result._tag === 'Failure') throw result.failure;
  return result.success;
}

export class ServiceHttp extends Context.Service<ServiceHttp, typeof fetch>()('tcger/ServiceHttp') {}

export function sendRequest(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  return Effect.flatMap(ServiceHttp, send => operation(signal => {
    const upstream = init?.signal ?? (input instanceof globalThis.Request ? input.signal : undefined);
    return send(input, { ...init, signal: upstream ? AbortSignal.any([upstream, signal]) : signal });
  }));
}

// Provider-specific retry and timeout policies remain at their call sites.
export function requestExternal(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  return execute(sendRequest(input, init).pipe(Effect.provideService(ServiceHttp, fetch)));
}

type Job = () => unknown;
export function parallel<const Jobs extends readonly Job[]>(jobs: Jobs) {
  // Each callback starts only when its fiber is scheduled. The array preserves
  // input order, so the return tuple has the same positions as the job tuple.
  return execute(Effect.forEach(jobs, job => operation(async () => job()), {
    concurrency: 'unbounded',
  })) as Promise<{ -readonly [I in keyof Jobs]: Awaited<ReturnType<Jobs[I]>> }>;
}

export function parallelMap<T, A>(
  items: readonly T[], run: (item: T, index: number) => Promise<A>, concurrency: number | 'unbounded' = 'unbounded',
) {
  return execute(Effect.forEach(items, (item, index) => operation(() => run(item, index)), { concurrency }));
}

export function runWithTimeout<A>(promise: Promise<A>, duration: number, timeoutError: () => Error) {
  return execute(operation(() => promise).pipe(
    Effect.timeoutOrElse({ duration, orElse: () => Effect.fail(timeoutError()) }),
  ));
}
