import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";

import { createRequestHandler, PRODUCTION_SCAN_INDEX_ROOT, runtimeConfigScript } from "./handlers.mjs";
import { sendWebResponse } from "./node-adapter.mjs";

const handle = createRequestHandler({ LOCAL_BACKEND_PROXY_PATH: "local-api", BACKEND_API_ORIGIN: "http://backend.invalid" });
const get = (path, init) => handle(new Request(`http://tcger.test${path}`, init));

test("the scan index origin matches the client constant", () => {
  const source = fs.readFileSync(new URL("../src/lib/scan/scan-index-assets.ts", import.meta.url), "utf8");
  assert.match(source, new RegExp(`PRODUCTION_SCAN_INDEX_ROOT =\\s*"${PRODUCTION_SCAN_INDEX_ROOT}"`));
});

test("app links redirect with identifiers and the visitor's query preserved", async () => {
  for (const [source, destination] of [
    ["/search?q=Black%20Lotus", "/cards?q=Black%20Lotus"],
    ["/binder/fixture-binder", "/collections?binder=fixture-binder"],
    ["/wishlist/a%2Fb?x=1&wishlist=other", "/wishlists?wishlist=a%2Fb&x=1"],
  ]) {
    const response = await get(source);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), destination);
  }
  assert.equal(await get("/binder/a/b"), undefined);
  assert.equal(await get("/search", { method: "POST" }), undefined);
});

test("association files are JSON and unknown API paths are not the app shell", async () => {
  for (const path of ["/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
  }
  assert.equal((await get("/api/cards/search")).status, 404);
  assert.equal(await get("/collections"), undefined);
});

test("the scan index proxy only serves the manifest and hashed objects", async () => {
  // URL parsing resolves ".." before routing, so traversal never reaches the proxy.
  assert.equal(await get("/workspace/scan-index/../secret"), undefined);
  assert.equal((await get("/workspace/scan-index/secret.json")).status, 404);
  assert.equal((await get("/workspace/scan-index/objects/not-a-hash.json")).status, 404);
  assert.equal((await get("/workspace/scan-index/manifest.json", { method: "POST" })).status, 405);
});

test("the scan index proxy compresses JSON and caches only hashed objects", async (t) => {
  const object = `/workspace/scan-index/objects/${"a".repeat(64)}`;
  const index = JSON.stringify({ entries: Array(500).fill("card") });
  t.mock.method(globalThis, "fetch", async (url) => new Response(String(url).endsWith(".json") ? index : "model"));

  const packed = await get(`${object}.json`, { headers: { "accept-encoding": "br, gzip" } });
  assert.equal(packed.headers.get("content-encoding"), "gzip");
  assert.equal(packed.headers.get("vary"), "Accept-Encoding");
  assert.match(packed.headers.get("cache-control"), /immutable/);
  assert.equal(gunzipSync(Buffer.from(await packed.arrayBuffer())).toString(), index);

  const plain = await get(`${object}.json`, { headers: { "accept-encoding": "gzip;q=0" } });
  assert.equal(plain.headers.get("content-encoding"), null);
  assert.equal(await plain.text(), index);

  const model = await get(`${object}.onnx`, { headers: { "accept-encoding": "gzip" } });
  assert.equal(model.headers.get("content-encoding"), null);
  assert.match(model.headers.get("cache-control"), /immutable/);

  const manifest = await get("/workspace/scan-index/manifest.json");
  assert.equal(manifest.headers.get("cache-control"), "no-store");
});

test("the node adapter keeps our encoding and drops one fetch already decoded", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/upstream") {
      res.setHeader("content-encoding", "gzip");
      return void res.end(gzipSync("upstream body"));
    }
    const response = req.url === "/ours"
      ? new Response(gzipSync("our body"), { headers: { "content-encoding": "gzip" } })
      : fetch(`${origin}/upstream`);
    void Promise.resolve(response).then((value) => sendWebResponse(res, value));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());
  assert.equal(await (await fetch(`${origin}/ours`)).text(), "our body");
  assert.equal(await (await fetch(`${origin}/forwarded`)).text(), "upstream body");
});

test("runtime configuration cannot close its script element", () => {
  // The production server fills this marker when it starts.
  assert.ok(fs.readFileSync(new URL("../index.html", import.meta.url), "utf8").includes("<!--tcger-runtime-config-->"));
  const html = runtimeConfigScript({ SINGLE_USER_MODE: "true", SINGLE_USER_USERNAME: "</script><script>alert(1)" });
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.match(html, /"enabled":true/);
});
