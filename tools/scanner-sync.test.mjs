import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import express from "express";
import {
  nativeTransport,
  serverLibrary,
  openClient,
} from "@tcg/client-runtime";
import { identify } from "@tcg/client-runtime/scanner";
test("real scan route respects the multipart set scope and delays a rejected upload", async (t) => {
  const servers = [];
  async function listen(app) {
    const s = app.listen(0, "127.0.0.1");
    servers.push(s);
    await once(s, "listening");
    return "http://127.0.0.1:" + s.address().port;
  }
  t.after(() => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
  });
  const session = express();
  session.get("/api/auth/get-session", (req, res) =>
    res.json({
      user: { id: req.headers.authorization, email: "test@example.test" },
    }),
  );
  const root = process.cwd();
  const dir = await mkdtemp(tmpdir() + "/tcger-scanner-");
  Object.assign(process.env, {
    CARD_SCAN_RATE_LIMIT: "2",
    CARD_SCAN_RATE_WINDOW_MS: "2000",
    NODE_ENV: "test",
    BACKEND_MODE: "convex",
    SINGLE_USER_MODE: "false",
    CONVEX_HTTP_ORIGIN: await listen(session),
    CARD_SCAN_STORE: "file",
    CARD_SCAN_DATA_DIR: dir + "/hashes",
    UPLOADS_DIR: dir + "/uploads",
  });
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { scanRouter } = await import(
    root + "/apps/server/src/api/routes/scan.router.ts"
  );
  const { upsertCardHashes } = await import(
    root + "/apps/server/src/modules/card-scan/hash-store.ts"
  );
  const { preprocessCardImage } = await import(
    root + "/apps/server/src/modules/card-scan/preprocess.ts"
  );
  const { computeRGBHash } = await import(
    root + "/apps/server/src/modules/card-scan/phash.ts"
  );
  const { computeCardFeatureHashes, flattenCardFeatureHashes } = await import(
    root + "/apps/server/src/modules/card-scan/feature-hashes.ts"
  );
  const raw = await readFile("apps/web/public/card-backs/pokemon.png");
  const normalized = await preprocessCardImage(raw);
  const hash = await computeRGBHash(normalized);
  await upsertCardHashes([
    {
      tcg: "pokemon",
      externalId: "one",
      name: "Scanner test",
      setCode: "FIRST",
      setName: "First",
      rarity: null,
      imageUrl: null,
      rHash: hash.r,
      gHash: hash.g,
      bHash: hash.b,
      hashSize: 16,
      ...flattenCardFeatureHashes(
        await computeCardFeatureHashes("pokemon", normalized),
      ),
    },
  ]);
  const app = express();
  app.use("/cards/scan", scanRouter);
  const base = await listen(app);
  const token = "scanner-test";
  const transport = nativeTransport(base, token);
  const client = openClient(serverLibrary(transport, token));
  t.after(() => client.close());
  const photo = {
    uri: "",
    width: 0,
    height: 0,
    file: new File([raw], "card.png", { type: "image/png" }),
  };
  const waits = [];
  const scan = (setCode, connection = client) =>
    identify(connection, photo, {
      engine: "phash",
      game: "pokemon",
      setCode,
      language: "en",
      interval: 1200,
      autoOpen: true,
      onRateLimit: (seconds) => waits.push(seconds),
    });
  const control = await scan("");
  assert.equal(control.cards[0].setCode, "FIRST");
  const excluded = await scan(" SECOND ");
  assert.equal(excluded.reviewRequired, true);
  assert.equal(excluded.cards.length, 0);
  // Prime a fresh user's quota with two fast requests before a real image.
  // Image preprocessing on slower hosts can take longer than a test window.
  const key = "limited-user";
  const limitedTransport = nativeTransport(base, key, async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 429) {
      assert.match(
        response.headers.get("Access-Control-Expose-Headers") ?? "",
        /Retry-After/i,
      );
    }
    return response;
  });
  const limited = openClient(serverLibrary(limitedTransport, key));
  t.after(() => limited.close());
  for (let i = 0; i < 2; i++) {
    const response = await fetch(base + "/cards/scan", {
      method: "POST",
      headers: { Authorization: "Bearer " + key },
    });
    assert.equal(response.status, 400);
    await response.text();
  }
  waits.length = 0;
  const included = await scan(" FIRST ", limited);
  assert.equal(included.cards[0].setCode, "FIRST");
  assert.equal(waits.length, 2);
  assert.ok(waits[0] >= 1);
  assert.equal(waits[1], 0);
});
