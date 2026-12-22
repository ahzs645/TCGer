// Server routes the web app needs beyond static files. The Vite dev server and
// the production server (server/index.mjs) both call this handler, so local
// development and the deployed container behave the same.
import { appAssociations, associationEnvironment } from "../src/lib/app-associations.mjs";
import { appLinkRedirects } from "../src/lib/app-links.mjs";

// Mirrors PRODUCTION_SCAN_INDEX_ROOT in src/lib/scan/scan-index-assets.ts;
// server/handlers.test.mjs fails if the two drift apart.
export const PRODUCTION_SCAN_INDEX_ROOT = "https://assets.tcger.ahmadjalil.com/scan-index";

const trimSlash = (value) => value.replace(/\/+$/, "");

function acceptsGzip(header) {
  return (header ?? "").split(",").some((item) => {
    const [name, ...parameters] = item.trim().toLowerCase().split(";");
    return name.trim() === "gzip" && !parameters.some((value) => /^\s*q=0(\.0*)?\s*$/.test(value));
  });
}

function forward(request, target, extraHeaders = {}) {
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("accept-encoding", "identity");
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  const init = { method: request.method, headers, redirect: "manual", signal: request.signal };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }
  return fetch(target, init);
}

/** Match `/binder/:id` style sources and fill the same names into the destination. */
function redirectFor(url) {
  for (const { source, destination, permanent } of appLinkRedirects) {
    const names = [];
    const pattern = source.replace(/:([A-Za-z]+)/g, (_, name) => (names.push(name), "([^/]+)"));
    const match = new RegExp(`^${pattern}/?$`).exec(url.pathname);
    if (!match) continue;
    let target = destination;
    names.forEach((name, index) => {
      target = target.replace(`:${name}`, encodeURIComponent(decodeURIComponent(match[index + 1])));
    });
    // Pass the visitor's own query through byte for byte ("%20" must not
    // become "+"), except for names the destination already sets.
    const fixed = new Set(new URL(target, url.origin).searchParams.keys());
    const passed = url.search.slice(1).split("&").filter((pair) => {
      if (!pair) return false;
      try {
        return !fixed.has(decodeURIComponent(pair.split("=")[0].replace(/\+/g, " ")));
      } catch {
        return true;
      }
    });
    const location = passed.length ? `${target}${target.includes("?") ? "&" : "?"}${passed.join("&")}` : target;
    return new Response(null, { status: permanent ? 308 : 307, headers: { Location: location } });
  }
  return undefined;
}

export function createRequestHandler(env = process.env) {
  const convexSiteUrl =
    env.CONVEX_SITE_URL_INTERNAL ?? env.NEXT_PUBLIC_CONVEX_SITE_URL ?? "http://localhost:3211";
  const publicSiteUrl = env.NEXT_PUBLIC_SITE_URL;
  const backendOrigin = trimSlash(
    env.BACKEND_API_ORIGIN || env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3004",
  );
  const localBackendProxyPath = env.LOCAL_BACKEND_PROXY_PATH
    ? `/${env.LOCAL_BACKEND_PROXY_PATH.replace(/^\/+|\/+$/g, "")}`
    : "";

  return async function handle(request) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/.well-known/assetlinks.json") {
      return Response.json(appAssociations(associationEnvironment(env)).android);
    }
    if (pathname === "/.well-known/apple-app-site-association") {
      return Response.json(appAssociations(associationEnvironment(env)).ios);
    }

    // Better Auth runs in Convex; keeping it same-origin lets session cookies apply.
    if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
      if (!["GET", "HEAD", "POST"].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
      }
      const publicUrl = new URL(publicSiteUrl ?? url.origin);
      const response = await forward(
        request.method === "HEAD" ? new Request(request.url, { headers: request.headers }) : request,
        new URL(`${pathname}${url.search}`, convexSiteUrl),
        {
          "x-forwarded-host": publicUrl.host,
          "x-forwarded-proto": publicUrl.protocol.replace(/:$/, ""),
        },
      );
      if (request.method !== "HEAD") return response;
      await response.body?.cancel();
      return new Response(null, { status: response.status, headers: response.headers });
    }

    // The scanner CDN only permits specific browser origins. Stream public model
    // files to local and self-hosted workspaces without forwarding credentials.
    if (pathname.startsWith("/workspace/scan-index/")) {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const file = pathname.slice("/workspace/scan-index/".length);
      if (file !== "manifest.json" && !/^objects\/[a-f0-9]{64}\.(json|bin|onnx)$/.test(file)) {
        return new Response(null, { status: 404 });
      }
      const upstream = await fetch(`${PRODUCTION_SCAN_INDEX_ROOT}/${file}`, {
        signal: request.signal,
        cache: "no-store",
        redirect: "error",
      });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        return new Response(null, { status: upstream.status });
      }
      const json = file.endsWith(".json");
      const headers = {
        "Content-Type": json ? "application/json" : "application/octet-stream",
        // Object names are content hashes, so only the manifest ever changes.
        "Cache-Control": file === "manifest.json" ? "no-store" : "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      };
      // fetch() has unpacked the index; send it compressed again (about 32 MB
      // instead of 106 MB for Magic).
      if (json && upstream.body) {
        headers.Vary = "Accept-Encoding";
        if (acceptsGzip(request.headers.get("accept-encoding"))) {
          return new Response(upstream.body.pipeThrough(new CompressionStream("gzip")), {
            headers: { ...headers, "Content-Encoding": "gzip" },
          });
        }
      }
      return new Response(upstream.body, { headers });
    }

    if (pathname === "/health") return forward(request, `${backendOrigin}/health${url.search}`);
    if (localBackendProxyPath && (pathname === localBackendProxyPath || pathname.startsWith(`${localBackendProxyPath}/`))) {
      return forward(request, `${backendOrigin}${pathname.slice(localBackendProxyPath.length) || "/"}${url.search}`);
    }

    // API calls that reach this server have no route here (a gateway normally
    // sends /api to the Express service). Answer plainly instead of with HTML.
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (request.method === "GET" || request.method === "HEAD") return redirectFor(url);
    return undefined;
  };
}

/** Deployment settings the browser reads before the app starts. */
export function runtimeConfigScript(env = process.env) {
  const config = {
    enabled: env.SINGLE_USER_MODE === "true",
    id: env.SINGLE_USER_ID ?? "single-user",
    email: env.SINGLE_USER_EMAIL ?? "local@tcger.test",
    username: env.SINGLE_USER_USERNAME ?? "tcger-local",
  };
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<script>window.__TCGER_SINGLE_USER__ = ${json};</script>`;
}
