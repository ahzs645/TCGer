import type { Result } from "effect/Result";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import type { LibraryService, Snapshot } from "./library";

export interface LibraryState {
  readonly value?: Snapshot;
  readonly error?: string;
  readonly phase: "loading" | "ready" | "stale" | "unauthorized";
  readonly cursor?: string;
}

type Start = (loop: Effect.Effect<void>, signal: AbortSignal) => void;

// A single read loop belongs to the mounted account, independent of which
// screens subscribe. No command or background write enters this retry loop.
export function createLibraryState(
  service: LibraryService,
  start: Start,
  options: { active?: boolean; demo?: boolean } = {},
) {
  const watch = options.demo ? undefined : service.watch;
  const listeners = new Set<() => void>();
  let active = options.active ?? true;
  let closed = false;
  let owner: AbortController | undefined;
  let current: LibraryState = { phase: "loading" };

  function supervise(signal: AbortSignal) {
    function publish(next: LibraryState) {
      if (signal.aborted) return;
      current = next;
      for (const notify of listeners) notify();
    }
    function rejected(cause: unknown) {
      if (!(
        cause &&
        typeof cause === "object" &&
        "unauthorized" in cause &&
        cause.unauthorized
      ))
        return false;
      publish({
        phase: "unauthorized",
        error: "Session expired. Sign in again to open your library.",
      });
      return true;
    }

    return Effect.gen(function* () {
      let failures = 0;
      while (!signal.aborted) {
        // Capture the version BEFORE reading. If a write lands during any of
        // the three reads, the next wait will return immediately.
        let cursor: string | undefined;
        if (watch) {
          const initial = yield* watch().pipe(
            Effect.timeout(3000),
            Effect.result,
          );
          if (initial._tag === "Success") cursor = initial.success;
          else if (rejected(initial.failure)) return;
        }
        const read = yield* service.load.pipe(
          Effect.timeout(30_000),
          Effect.result,
        );
        if (read._tag === "Failure") {
          if (rejected(read.failure)) return;
          const error =
            read.failure._tag === "ClientError"
              ? read.failure.message
              : "Library request timed out.";
          publish({ ...current, phase: "stale", error });
          if (!watch) return;
          const delay = Math.min(30_000, 1000 * 2 ** failures++);
          yield* Effect.sleep(delay + Math.floor(Math.random() * delay * 0.25));
          continue;
        }

        failures = 0;
        const previous = current.value;
        const value =
          previous && Equal.equals(previous, read.success)
            ? previous
            : read.success;
        // Publish the cursor only together with a successful complete read.
        publish({ phase: "ready", value, cursor });
        if (!watch) return;
        if (!cursor) {
          // Older installations may not expose the optional endpoint.
          yield* Effect.sleep(30_000);
          continue;
        }
        const started = Date.now();
        while (Date.now() - started < 120_000) {
          const before = Date.now();
          const response: Result<string, unknown> = yield* watch(cursor).pipe(
            Effect.timeout(27_000),
            Effect.result,
          );
          if (response._tag === "Failure") {
            if (rejected(response.failure)) return;
            yield* Effect.sleep(5000);
            break;
          }
          // Throttle immediate responses, including alternating replicas.
          const elapsed = Date.now() - before;
          if (elapsed < 1000) yield* Effect.sleep(1000 - elapsed);
          if (response.success !== cursor) break;
        }
      }
    });
  }

  function stop() {
    owner?.abort();
    owner = undefined;
  }
  function restart() {
    stop();
    if (
      closed ||
      !active ||
      !listeners.size ||
      current.phase === "unauthorized"
    )
      return;
    const next = new AbortController();
    owner = next;
    // A batch of invalidations during the same commit needs just one read.
    queueMicrotask(() => {
      if (!next.signal.aborted) start(supervise(next.signal), next.signal);
    });
  }
  return {
    read: () => current,
    subscribe(notify: () => void) {
      if (closed) return () => {};
      listeners.add(notify);
      if (listeners.size === 1) restart();
      return () => {
        listeners.delete(notify);
        if (!listeners.size) stop();
      };
    },
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      restart();
    },
    refresh: restart,
    close() {
      closed = true;
      stop();
      listeners.clear();
      current = { phase: "loading" };
    },
  };
}
