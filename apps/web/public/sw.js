/**
 * TCGer service worker — offline-first PWA + server-free scanner assets.
 *
 * Caching strategy:
 *   - scan-index manifest  → network-first (so an index version bump is picked
 *                            up), cache fallback when offline.
 *   - scan-index artifacts → cache-first (immutable per version; the loader
 *                            re-fetches a new file name / re-validates by version).
 *   - catalog manifest     → network-first; per-game packs → cache-first.
 *   - downloaded pack sets → explicit per-set caches; card art and shared pack
 *                            assets resolve cache-first while offline.
 *   - model + wasm + OCR   → cache-first (DINOv2 ONNX, ORT wasm, Tesseract from
 *                            CDNs; opaque responses allowed) → fully offline scan.
 *   - navigations          → network-first with cached app-shell fallback.
 *
 * Bump CACHE_VERSION to roll all caches.
 */

const CACHE_VERSION = "tcger-v2";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const SCAN_CACHE = `${CACHE_VERSION}-scan`;
const CATALOG_CACHE = `${CACHE_VERSION}-catalog`;
const MODEL_CACHE = `${CACHE_VERSION}-model`;
const PACK_CACHE_PREFIX = `${CACHE_VERSION}-pack-`;
const workerUrl = new URL(self.location.href);
const CATALOG_ORIGIN =
  workerUrl.searchParams.get("catalogOrigin") || self.location.origin;
const CATALOG_PATH = `/${(
  workerUrl.searchParams.get("catalogPath") || "/catalog"
).replace(/^\/+|\/+$/g, "")}`;
const SCAN_INDEX_ORIGIN =
  workerUrl.searchParams.get("scanIndexOrigin") || self.location.origin;
const SCAN_INDEX_PATH = `/${(
  workerUrl.searchParams.get("scanIndexPath") || "/scan-index"
).replace(/^\/+|\/+$/g, "")}`;

const APP_SHELL = [
  "/",
  "/scan",
  "/manifest.webmanifest",
  "/card-backs/pokemon.png",
  "/card-backs/magic.png",
  "/card-backs/yugioh.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

function isModelAsset(url) {
  return (
    /huggingface\.co|hf\.co|cdn-lfs|jsdelivr\.net|unpkg\.com/.test(url.host) ||
    url.pathname.includes("/models/") ||
    url.pathname.includes("ort-wasm") ||
    url.pathname.includes("tesseract") ||
    /\.(onnx|wasm)(\?|$)/.test(url.pathname)
  );
}

function isCatalogAsset(url) {
  return (
    url.origin === CATALOG_ORIGIN &&
    (url.pathname === `${CATALOG_PATH}/manifest.json` ||
      url.pathname.startsWith(`${CATALOG_PATH}/`))
  );
}

function isScanIndexAsset(url) {
  return (
    url.origin === SCAN_INDEX_ORIGIN &&
    (url.pathname === `${SCAN_INDEX_PATH}/manifest.json` ||
      url.pathname.startsWith(`${SCAN_INDEX_PATH}/`))
  );
}

function isPackAsset(url) {
  return (
    (url.origin === self.location.origin &&
      url.pathname.startsWith("/pack/")) ||
    url.hostname === "assets.tcgdex.net"
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Explicit workspace installs own the verified copy in IndexedDB.
  if (req.cache === "no-store" && (isScanIndexAsset(url) || isModelAsset(url))) return;

  if (
    isScanIndexAsset(url) &&
    url.pathname === `${SCAN_INDEX_PATH}/manifest.json`
  ) {
    event.respondWith(networkFirst(req, SCAN_CACHE));
    return;
  }
  if (isScanIndexAsset(url)) {
    event.respondWith(cacheFirst(req, SCAN_CACHE));
    return;
  }
  if (isCatalogAsset(url) && url.pathname === `${CATALOG_PATH}/manifest.json`) {
    event.respondWith(networkFirst(req, CATALOG_CACHE));
    return;
  }
  if (isCatalogAsset(url)) {
    event.respondWith(cacheFirst(req, CATALOG_CACHE));
    return;
  }
  if (isModelAsset(url)) {
    event.respondWith(cacheFirst(req, MODEL_CACHE));
    return;
  }
  if (isPackAsset(url)) {
    event.respondWith(downloadedPackFirst(req));
    return;
  }
  if (url.origin === self.location.origin && req.mode === "navigate") {
    event.respondWith(networkFirst(req, STATIC_CACHE));
    return;
  }
});

async function downloadedPackFirst(req) {
  const names = await caches.keys();
  for (const name of names) {
    if (!name.startsWith(PACK_CACHE_PREFIX)) continue;
    const hit = await (await caches.open(name)).match(req);
    if (hit) return hit;
  }
  return fetch(req);
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const fallback = await cache.match(req);
    if (fallback) return fallback;
    throw err;
  }
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetchWithTimeout(req, 4_000);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const fallback = await cache.match(req);
    if (fallback) return fallback;
    throw err;
  }
}

async function fetchWithTimeout(req, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(req, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}
