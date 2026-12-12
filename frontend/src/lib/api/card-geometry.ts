import { makeCardGeometryApi } from "@tcg/client-runtime/api/card-geometry";
import { API_BASE_URL } from "./base-url";
import { sessionFetch } from "./session-fetch";

export { GeometryTimeoutError } from "@tcg/client-runtime/api/card-geometry";

export function createCardGeometryClient(fetcher: typeof fetch = sessionFetch) {
  return makeCardGeometryApi({ baseUrl: API_BASE_URL, request: fetcher });
}

export const cardGeometryClient = createCardGeometryClient();
