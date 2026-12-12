import * as Effect from "effect/Effect";
import { parseServerFeatures } from "./api/health-features";
import { attempt, ClientError } from "./library";
import type { ApiTransport } from "./transport";

export function readCapabilities(transport: ApiTransport) {
  return attempt(async (signal) => {
    const response = await transport.request(transport.baseUrl + "/health", {
      signal,
    });
    if (!response.ok)
      throw new Error("Server availability could not be checked.");
    return parseServerFeatures(await response.json());
  }).pipe(
    Effect.timeout("8 seconds"),
    Effect.mapError(
      () => new ClientError({ message: "Server unavailable. Try again." }),
    ),
  );
}

export function loadCapabilities(transport: ApiTransport) {
  return Effect.runPromise(readCapabilities(transport));
}
