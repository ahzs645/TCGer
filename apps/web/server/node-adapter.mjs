// Bridges Node's http objects and the Fetch API types the handlers use.
import { Readable } from "node:stream";

export function toWebRequest(req) {
  const protocol = req.headers["x-forwarded-proto"]?.split(",")[0].trim() || (req.socket.encrypted ? "https" : "http");
  const host = req.headers.host ?? "localhost";
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name.startsWith(":")) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const controller = new AbortController();
  req.on("close", () => { if (!req.complete) controller.abort(); });
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.originalUrl ?? req.url ?? "/", `${protocol}://${host}`), {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? "half" : undefined,
    signal: controller.signal,
  });
}

const dropped = new Set(["content-length", "transfer-encoding", "connection", "keep-alive"]);

export async function sendWebResponse(res, response) {
  res.statusCode = response.status;
  // fetch() has already decoded an upstream body, so its encoding no longer
  // describes it. Only fetched responses have a URL; ours may be compressed.
  const decoded = Boolean(response.url);
  for (const [name, value] of response.headers) {
    if (name === "set-cookie" || dropped.has(name) || (decoded && name === "content-encoding")) continue;
    res.setHeader(name, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader("set-cookie", cookies);
  if (!response.body) return void res.end();
  await new Promise((resolve, reject) => {
    Readable.fromWeb(response.body).on("error", reject).pipe(res).on("finish", resolve).on("error", reject);
  });
}
