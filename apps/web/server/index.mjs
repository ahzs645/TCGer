// Production server for the built web app: the routes in handlers.mjs, then
// static files from dist/, then index.html so client-side routes load directly.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createRequestHandler, runtimeConfigScript } from "./handlers.mjs";
import { sendWebResponse, toWebRequest } from "./node-adapter.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// Settings recorded by the build apply unless the environment overrides them.
const defaultsPath = path.join(here, "build-env.json");
const env = { ...(fs.existsSync(defaultsPath) ? JSON.parse(fs.readFileSync(defaultsPath, "utf8")) : {}), ...process.env };

const dist = path.resolve(here, process.env.WEB_DIST_DIR ?? "../dist");
const indexPath = path.join(dist, "index.html");
if (!fs.existsSync(indexPath)) {
  console.error(`No build found at ${dist}. Run the web build first.`);
  process.exit(1);
}
const indexHtml = fs.readFileSync(indexPath, "utf8").replace("<!--tcger-runtime-config-->", runtimeConfigScript(env));

const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ".wasm": "application/wasm", ".onnx": "application/octet-stream", ".bin": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8", ".glb": "model/gltf-binary", ".ktx2": "image/ktx2", ".map": "application/json",
};

function staticFile(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return undefined; }
  const file = path.join(dist, decoded);
  if (file !== dist && !file.startsWith(dist + path.sep)) return undefined;
  try { return fs.statSync(file).isFile() ? file : undefined; } catch { return undefined; }
}

const handle = createRequestHandler(env);
const server = http.createServer(async (req, res) => {
  try {
    const request = toWebRequest(req);
    const response = await handle(request);
    if (response) return await sendWebResponse(res, response);

    const { pathname } = new URL(request.url);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      return res.end();
    }
    const file = staticFile(pathname);
    if (file && file !== indexPath) {
      const hashed = pathname.startsWith("/_app/");
      res.writeHead(200, {
        "Content-Type": types[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": fs.statSync(file).size,
        "Cache-Control": hashed ? "public, max-age=31536000, immutable" : pathname === "/sw.js" ? "no-cache" : "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
      return req.method === "HEAD" ? res.end() : fs.createReadStream(file).pipe(res);
    }
    // A missing asset should be a 404, not the app shell with the wrong type.
    const extension = path.extname(pathname).toLowerCase();
    if (extension !== ".html" && extension in types) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    res.writeHead(200, { "Content-Type": types[".html"], "Cache-Control": "no-cache" });
    res.end(req.method === "HEAD" ? undefined : indexHtml);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Upstream request failed");
  }
});

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOSTNAME ?? "0.0.0.0";
server.listen(port, host, () => console.log(`TCGer web listening on http://${host}:${port}`));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.close(() => process.exit(0)));
