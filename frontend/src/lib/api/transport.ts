import { request } from "@tcg/client-runtime/transport";
import { API_BASE_URL } from "./base-url";
import { sessionFetch } from "./session-fetch";

export const sessionTransport = {
  baseUrl: API_BASE_URL,
  request: sessionFetch,
};
export const publicTransport = { baseUrl: API_BASE_URL, request };
