import * as Effect from "effect/Effect";
import * as Data from "effect/Data";

export type ApiTransport = {
  readonly baseUrl: string;
  readonly request: (url: string, init?: RequestInit) => Promise<Response>;
};

export class SessionExpiredError extends Error {
  constructor() {
    super("Session expired. Sign in again.");
  }
}

export class SessionChangedError extends Error {
  constructor() {
    super(
      "The account or server changed. Reopen this action in the current session.",
    );
    this.name = "SessionChangedError";
  }
}

export class TransportError extends Data.TaggedError("TransportError")<{
  readonly cause: unknown;
}> {}

export type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// Resolve global fetch at dispatch time so the browser's demo interceptor and
// native fetch implementation can be installed after the modules load.
export const fetchResponse = (
  input: RequestInfo | URL,
  init?: RequestInit,
  send: Fetch = globalThis.fetch,
) =>
  Effect.tryPromise({
    try: (signal) =>
      send(input, {
        ...init,
        signal:
          init?.signal ??
          (typeof Request !== "undefined" && input instanceof Request
            ? input.signal
            : signal),
      }),
    catch: (cause) => new TransportError({ cause }),
  });

// Promise boundary for existing callers that handle AbortError and network errors.
export function request(
  input: RequestInfo | URL,
  init?: RequestInit,
  send?: Fetch,
) {
  return Effect.runPromise(
    fetchResponse(input, init, send).pipe(
      Effect.mapError((error) => error.cause),
    ),
  );
}

export function guardResponse(
  response: Response,
  assertCurrent: () => void,
): Response {
  return new Proxy(response, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "clone")
        return () => guardResponse(target.clone(), assertCurrent);
      if (
        ["json", "text", "blob", "arrayBuffer", "formData", "bytes"].includes(
          String(property),
        ) &&
        typeof value === "function"
      ) {
        return async (...args: unknown[]) => {
          try {
            return await value.apply(target, args);
          } finally {
            assertCurrent();
          }
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export function normalizeServer(input: string, development = false) {
  const url = new URL(input.trim());
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === "https:" || (development && url.protocol === "http:"))
  ) {
    throw new Error(
      "Use an HTTPS API address without credentials, query or fragment.",
    );
  }
  return url.href.replace(/\/+$/, "");
}

// One transport per native sign-in. Never use cookies left by another server or
// an earlier sign-in, including on calls that request browser credentials.
export function nativeTransport(baseUrl: string, token: string, send?: Fetch) {
  let closed = false;
  function assertCurrent() {
    if (closed) throw new SessionChangedError();
  }
  return {
    baseUrl,
    close() {
      closed = true;
    },
    async request(url: string, init?: RequestInit) {
      assertCurrent();
      const target = new URL(url);
      const headers = new Headers(init?.headers);
      const bearer = headers.get("Authorization");
      if (
        !target.href.startsWith(baseUrl + "/") ||
        target.origin !== new URL(baseUrl).origin ||
        (bearer && bearer !== "Bearer " + token)
      )
        throw new SessionChangedError();
      if (
        target.pathname.endsWith("/users/me/change-password") ||
        (init?.method === "DELETE" && target.pathname.endsWith("/users/me"))
      )
        headers.set("Origin", target.origin);
      try {
        const response = await request(
          url,
          { ...init, headers, credentials: "omit", redirect: "error" },
          send,
        );
        return guardResponse(response, assertCurrent);
      } finally {
        assertCurrent();
      }
    },
  } satisfies ApiTransport & { close(): void };
}
