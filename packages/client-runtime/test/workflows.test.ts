import assert from "node:assert/strict";
import { test } from "node:test";
import { openClient } from "../src/library";
import { localLibrary } from "../src/local";
import { scopedStore, submitOnce } from "../src/inventory";
import {
  intakeBody,
  moneyCents,
  type InventoryCommand,
} from "../src/operations";
import {
  collectorSuggestion,
  recoverOrientation,
  scoreReplay,
  pageGrid,
  reviewLocalChoice,
  replayReport,
  summarizeReplay,
  bounds,
  grid,
  observe,
  pageInput,
  readRecording,
  safeQuad,
  savedPocket,
  identify,
} from "../src/scanner";
import { simulate, sets, bestPull, possiblePackCards } from "../src/packs";
import { makeBinderPagesApi } from "../src/api/binder-pages";
import { serverLibrary } from "../src/remote";

const card = { id: "sv1-1", name: "Pikachu", tcg: "pokemon" };
function memory() {
  const data = new Map<string, string>();
  return {
    read: async (k: string) => data.get(k) ?? null,
    write: async (k: string, v: string) => {
      data.set(k, v);
    },
  };
}
const intake: InventoryCommand = {
  type: "intake",
  input: {
    operationId: "op",
    collectionId: "1",
    source: "scanner",
    rows: [{ rowId: "r1", card, quantity: 2 }],
  },
};
test("physical intake and sales replay through SQLite documents after reload", async () => {
  let id = 0;
  const db = memory();
  const connect = () =>
    openClient(
      localLibrary({
        read: () => db.read("doc"),
        write: (v) => db.write("doc", v),
        newId: () => String(++id),
      }),
    );
  const client = connect();
  await client.change({
    type: "create",
    kind: "binders",
    name: "Binder",
    colorHex: "123456",
  });
  const receipt = await client.localCommit!(intake);
  assert.ok("entryIds" in receipt);
  assert.equal(receipt.entryIds.length, 2);
  await client.close();
  const reopened = connect();
  assert.deepEqual(await reopened.localCommit!(intake), receipt);
  assert.equal((await reopened.load()).binders[0].cards.length, 2);
  const sale: InventoryCommand = {
    type: "sale",
    input: {
      operationId: "sale",
      collectionId: "1",
      copyIds: [receipt.entryIds[0]],
      amount: 12.34,
      currency: "USD",
      removeFromInventory: true,
    },
  };
  const sold = await reopened.localCommit!(sale);
  assert.deepEqual(await reopened.localCommit!(sale), sold);
  await assert.rejects(
    reopened.localCommit!({ ...sale, input: { ...sale.input, amount: 3 } }),
    /different request/,
  );
  await assert.rejects(
    reopened.localCommit!({
      ...sale,
      input: { ...sale.input, operationId: "new" },
    }),
    /changed/,
  );
  assert.equal((await reopened.load()).binders[0].cards.length, 1);
  await reopened.close();
});
test("pending intake survives an ambiguous response, isolates accounts, and requires identical replay", async () => {
  const db = memory(),
    files = scopedStore(db, "one");
  const receipt = {
    operationId: "op",
    rows: [{ rowId: "r1", entryIds: ["a", "b"] }],
    entryIds: ["a", "b"],
  };
  await files.put("tray", [{ rowId: "r1", selected: true }]);
  await assert.rejects(
    submitOnce(files, intake, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.deepEqual(await scopedStore(db, "one").get("pending", null), intake);
  assert.equal(await scopedStore(db, "two").get("pending", null), null);
  await assert.rejects(
    submitOnce(
      files,
      { type: "intake", input: { ...intake.input, operationId: "other" } },
      async () => receipt,
    ),
    /pending/,
  );
  const added = { rowId: "r2", selected: true };
  await files.put("tray", [{ rowId: "r1", selected: false }, added]);
  await assert.rejects(
    submitOnce(files, intake, async () => ({ ...receipt, rows: [] })),
    /Incomplete/,
  );
  assert.deepEqual(await files.get("pending", null), intake);
  await submitOnce(files, intake, async () => receipt);
  assert.deepEqual(await scopedStore(db, "one").get("tray", []), [added]);
  assert.equal(await files.get("pending", null), null);
  assert.deepEqual(await files.get("receipt", null), receipt);
});
test("cost amounts preserve exact cents, sealed deductions require a physical opening", () => {
  assert.equal(moneyCents("19.9"), 1990);
  assert.equal(moneyCents("0.29"), 29);
  for (const amount of ["-20", "1e3", "0.006", "12,90", "Infinity", "0"])
    assert.throws(() => moneyCents(amount));
  const linked = {
    ...intake.input,
    sealedInventoryId: "stock",
    openedQuantity: 1,
  };
  assert.throws(() => intakeBody(linked));
  assert.equal(
    intakeBody({ ...linked, source: "physical-opening" }).openedQuantity,
    1,
  );
});
test("multi-frame consensus suppresses held cards, unresolved printings and catalog rejections", async () => {
  const choice = { cards: [card], confidence: 0.9, diagnostics: {} };
  const first = observe(undefined, choice),
    second = observe(first, choice),
    third = observe(second, choice);
  assert.equal(second.accept, false);
  assert.equal(third.accept, true);
  assert.equal(observe(third, choice).accept, false);
  const empty = { ...choice, cards: [] };
  const other = { ...choice, cards: [{ ...card, id: "other" }] };
  let held = third;
  for (const frame of [
    choice,
    empty,
    choice,
    choice,
    choice,
    other,
    other,
    other,
    empty,
    { ...choice, reviewRequired: true },
    empty,
  ]) {
    held = observe(held, frame);
    assert.equal(held.accept, false);
    assert.ok(held.held);
  }
  const clear = observe(held, empty);
  assert.equal(clear.held, undefined);
  assert.equal(
    observe(observe(observe(clear, choice), choice), choice).accept,
    true,
  );
  assert.equal(observe(second, { ...choice, reviewRequired: true }).frames, 0);
  assert.equal(
    observe(second, { ...choice, cards: [{ ...card, id: "other" }] }).frames,
    1,
  );
  const client = openClient(
    serverLibrary(
      {
        baseUrl: "https://example.test",
        request: async () =>
          Response.json({
            match: { ...card, externalId: card.id, confidence: 95 },
            candidates: [],
            meta: { catalogDecision: { accepted: false } },
          }),
      },
      "token",
    ),
  );
  const rejected = await identify(
    client,
    { uri: "", width: 10, height: 10, file: new File(["image"], "test.jpg") },
    {
      game: "pokemon",
      engine: "embedding",
      language: "en",
      interval: 500,
      setCode: "",
      autoOpen: true,
    },
  );
  assert.equal(rejected.reviewRequired, true);
  assert.equal(observe(second, rejected).accept, false);
  await client.close();
});
test("corrected binder corners preserve slot and revision and reject crossing outlines", () => {
  assert.throws(() => safeQuad([bounds[0], bounds[2], bounds[1], bounds[3]]));
  assert.equal(grid().length, 9);
  const input = pageInput(2, 7, [
    { index: 5, quad: grid()[5], selected: card },
    { index: 1, quad: bounds },
  ]);
  assert.equal(input.expectedRevision, 7);
  assert.equal(input.placements.length, 1);
  const reopened = savedPocket(input.placements[0]);
  assert.equal(reopened.index, 5);
  assert.deepEqual(reopened.quad, grid()[5]);
  assert.equal(reopened.selected?.id, card.id);
});
test("photo uploads use the revision returned by the placement write", async () => {
  const requests: RequestInit[] = [];
  const api = makeBinderPagesApi({
    baseUrl: "https://example.test",
    request: async (_, init) => {
      requests.push(init!);
      return Response.json({ revision: requests.length + 7 });
    },
  });
  await api.saveBinderPage(
    "token",
    "id",
    pageInput(1, 7, []),
    new Blob(["photo"]),
  );
  assert.equal((requests[1].body as FormData).get("expectedRevision"), "8");
});
test("recording imports only accept embedded JPEGs, never a remote URI or a local file path", () => {
  const frame = {
    game: "pokemon",
    duration: 4,
    image: "data:image/jpeg;base64,/9j/AA==",
  };
  assert.equal(
    readRecording({ frames: [frame] }, "id").frames[0].game,
    "pokemon",
  );
  for (const image of [
    "file:///secret",
    "https://example.test/photo",
    "data:text/html;base64,abcd",
  ])
    assert.throws(() => readRecording({ frames: [{ ...frame, image }] }, "id"));
});
test("simulations only draw from the selected set and have no physical inventory commands", () => {
  for (const pool of Object.keys(sets)) {
    const cards = new Set(possiblePackCards(pool).map((c) => c.id));
    const result = simulate(pool, 5, "run");
    assert.equal(result.packs.length, 5);
    assert.ok(
      result.packs
        .flat()
        .every((c) => cards.has(c.cardId) && c.collectorNumber),
    );
    assert.ok(cards.has(bestPull(result.packs.flat()).id));
    assert.equal("collectionId" in result, false);
  }
  assert.throws(() => simulate("unknown", 1, "bad"));
  assert.throws(() => simulate("base1", 11, "bad"));
});

test("scan admission rejects incompatible games before upload and cancels quota waits", async () => {
  let calls = 0;
  const client = openClient(
    serverLibrary(
      {
        baseUrl: "https://example.test",
        request: async () => {
          calls++;
          return Response.json(
            { error: "SCAN_BUSY" },
            { status: 429, headers: { "Retry-After": "60" } },
          );
        },
      },
      "key",
    ),
  );
  const photo = {
    uri: "",
    width: 10,
    height: 10,
    file: new File(["image"], "photo.jpg"),
  };
  const options = {
    game: "magic",
    engine: "embedding" as const,
    language: "en",
    interval: 1200,
    setCode: "",
    autoOpen: true,
  };
  try {
    await assert.rejects(identify(client, photo, options), /does not support/);
    await assert.rejects(
      identify(client, photo, {
        ...options,
        game: "onepiece",
        engine: "phash",
      }),
      /does not support/,
    );
    assert.equal(calls, 0);
    const cancel = new AbortController();
    let wait = 0;
    await assert.rejects(
      identify(
        client,
        photo,
        {
          ...options,
          engine: "phash",
          onRateLimit(seconds) {
            wait = seconds;
            cancel.abort();
          },
        },
        cancel.signal,
      ),
    );
    assert.equal(wait, 60);
    assert.equal(calls, 1);
  } finally {
    await client.close();
  }
});

test("tray edits are serialized with receipt reconciliation, including after a write failure", async () => {
  const db = memory();
  let fail = true;
  const files = scopedStore(
    {
      ...db,
      write: async (key, value) => {
        if (fail && key.endsWith("tray")) {
          fail = false;
          throw new Error("no space");
        }
        await db.write(key, value);
      },
    },
    "tray-test",
  );
  const entry = { rowId: "r2" };
  const receipt = {
    operationId: "op",
    rows: [{ rowId: "r1", entryIds: ["a", "b"] }],
    entryIds: ["a", "b"],
  };
  await assert.rejects(
    submitOnce(files, intake, async () => receipt),
    /no space/,
  );
  assert.deepEqual(await files.get("pending", null), intake);
  const append = () =>
    files.update<{ rowId: string }[]>("tray", [], (rows) => [...rows, entry]);
  await Promise.all([submitOnce(files, intake, async () => receipt), append()]);
  assert.deepEqual(await files.get("tray", []), [entry]);
  assert.equal(await files.get("pending", null), null);
});

test("on-device recognition shares the Effect client without uploading frames or falling back after a failure", async () => {
  let uploads = 0;
  let calls = 0;
  const client = openClient({
    ...serverLibrary(
      {
        baseUrl: "https://example.test",
        request: async () => {
          uploads++;
          throw new Error("Unexpected upload");
        },
      },
      "token",
    ),
    scanner: {
      async diagnostics(install, verify) {
        assert.equal(install, "pokemon");
        assert.equal(verify, false);
        return { pokemon: { state: "Installed" } };
      },
      async recognize(uri, game, hint, options) {
        assert.ok(options?.signal instanceof AbortSignal);
        assert.equal(options.file?.name, "photo.jpg");
        assert.equal(options.binder, true);
        calls++;
        assert.deepEqual(
          [uri, game, hint],
          ["file:///cache/scan.jpg", "pokemon", "SV"],
        );
        if (calls === 2) throw new Error("Model unavailable");
        return {
          cards: [card],
          confidence: 0.99,
          diagnostics: {},
          reviewRequired: false,
        };
      },
    },
  });
  try {
    const photo = {
      uri: "file:///cache/scan.jpg",
      width: 10,
      height: 10,
      file: new File(["image"], "photo.jpg"),
    };
    const settings = {
      game: "pokemon",
      engine: "local" as const,
      binder: true,
      language: "en",
      setCode: "SV",
      autoOpen: true,
      interval: 1200,
    };
    assert.deepEqual(
      await client.scanner!.diagnostics({ game: "pokemon", refresh: true }),
      { pokemon: { state: "Installed" } },
    );
    assert.deepEqual((await identify(client, photo, settings)).cards, [card]);
    await assert.rejects(
      identify(client, photo, settings),
      /Model unavailable/,
    );
    await assert.rejects(
      identify(client, photo, { ...settings, model: "dinov2" }),
      /no on-device model/,
    );
    assert.equal(calls, 2);
    assert.equal(uploads, 0);
  } finally {
    await client.close();
  }
});

test("automatic capture respects set scope even if an older server ignores the hint", async () => {
  const client = openClient(
    serverLibrary(
      {
        baseUrl: "https://example.test",
        request: async () =>
          Response.json({
            match: {
              externalId: card.id,
              name: card.name,
              tcg: "pokemon",
              confidence: 99,
              setCode: "OTHER",
            },
            candidates: [],
          }),
      },
      "token",
    ),
  );
  try {
    const photo = {
      uri: "",
      width: 10,
      height: 10,
      file: new File(["image"], "photo.jpg"),
    };
    const result = await identify(client, photo, {
      engine: "phash",
      game: "pokemon",
      language: "en",
      autoOpen: true,
      setCode: "SV",
      interval: 1200,
    });
    assert.equal(result.reviewRequired, true);
    assert.equal(result.confidence, 0);
  } finally {
    await client.close();
  }
});

test("the scanner never repeats an ambiguous failure or an unrecognized throttle", async () => {
  for (const response of [
    Response.json({ message: "Temporary failure" }, { status: 503 }),
    Response.json(
      { error: "OTHER" },
      { status: 429, headers: { "Retry-After": "1" } },
    ),
    Response.json(
      { error: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": "999" } },
    ),
    Response.json({ error: "SCAN_BUSY" }, { status: 429 }),
    null,
  ]) {
    let count = 0;
    const client = openClient(
      serverLibrary(
        {
          baseUrl: "https://example.test",
          request: async () => {
            count++;
            if (!response) throw new Error("Dropped connection");
            return response;
          },
        },
        "token",
      ),
    );
    try {
      await assert.rejects(
        identify(
          client,
          {
            uri: "",
            width: 10,
            height: 10,
            file: new File(["image"], "photo.jpg"),
          },
          {
            game: "pokemon",
            engine: "phash",
            language: "en",
            interval: 1200,
            setCode: "",
            autoOpen: true,
            upload: true,
          },
        ),
      );
      assert.equal(count, 1);
    } finally {
      await client.close();
    }
  }
});

test("collector OCR is a unique same-card hint and never resolves conflicting printings", () => {
  const a = { ...card, setCode: "SV1", collectorNumber: "42" },
    b = { ...card, id: "sv2-42", setCode: "SV2", collectorNumber: "042" };
  assert.equal(collectorSuggestion([a, b], "042/102"), undefined);
  assert.equal(collectorSuggestion([a, b], "SV2 42 / 102"), b.id);
  assert.equal(collectorSuggestion([a, b], "sv1 SV2 042/102"), undefined);
  assert.equal(
    collectorSuggestion([a, { ...b, collectorNumber: "11" }], "SV2 42"),
    undefined,
  );
  assert.equal(
    collectorSuggestion([a, { ...b, name: "Eevee" }], "SV2 42"),
    undefined,
  );
  assert.equal(
    collectorSuggestion(
      [{ ...card, tcg: "yugioh", setCode: "LOB-001" }],
      "LOB-001",
    ),
    card.id,
  );
  assert.equal(collectorSuggestion([card], "001/198"), card.id);
});

test("rotations only rescue weak photos as suggestions and skip blanks", async () => {
  const signal = new AbortController().signal;
  const weak = {
    cards: [],
    confidence: 0,
    reviewRequired: true,
    diagnostics: {},
  };
  const strong = {
    cards: [card],
    confidence: 0.91,
    reviewRequired: false,
    diagnostics: {},
  };
  const angles: number[] = [];
  const retry = async (angle: number) => {
    angles.push(angle);
    return angle === 180 ? strong : weak;
  };
  const rescued = await recoverOrientation(weak, retry, signal);
  assert.equal(rescued.rotation, 180);
  assert.equal(rescued.choice.reviewRequired, true);
  assert.deepEqual(rescued.choice.cards, [card]);
  await recoverOrientation(strong, retry, signal);
  await recoverOrientation(
    { ...weak, diagnostics: { reason: "card-back" } },
    retry,
    signal,
  );
  await recoverOrientation(
    { ...weak, diagnostics: { reason: "blank" } },
    retry,
    signal,
  );
  assert.deepEqual(angles, [90, 180, 270]);
  assert.equal(
    (
      await recoverOrientation(
        weak,
        async () => ({ ...strong, reviewRequired: true }),
        signal,
      )
    ).rotation,
    0,
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    recoverOrientation(weak, retry, controller.signal),
    /cancelled/,
  );
});

test("replay counts reviewed labels, negatives and abstentions separately from previous predictions", () => {
  const frame = {
    image: "data:image/jpeg;base64,/9j/AA==",
    game: "pokemon",
    actual: card.id,
    duration: 0,
    diagnostics: {},
  };
  const match = { cards: [card], confidence: 0.93, diagnostics: {} };
  const blank = { ...match, cards: [], reviewRequired: true };
  const positive = { ...frame, expected: card.id };
  const scores = [
    scoreReplay(frame, match, 10),
    scoreReplay(positive, match, 20),
    scoreReplay(positive, blank, 30),
    scoreReplay(positive, { ...match, reviewRequired: true }, 40),
    scoreReplay({ ...frame, negative: true }, match, 50),
    scoreReplay({ ...frame, negative: true }, blank, 60),
  ];
  assert.deepEqual(summarizeReplay(scores), {
    correct: 1,
    wrong: 1,
    review: 1,
    rejected: 1,
    missed: 1,
    unlabeled: 1,
    positive: 3,
    top1: 2,
    top5: 2,
    p50: 30,
    p95: 60,
  });
  assert.throws(
    () =>
      readRecording({ frames: [{ ...positive, negative: true }] }, "invalid"),
    /Invalid recording/,
  );
});

test("page alignment shares perspective seams and rejects folded pages", () => {
  for (const size of [2, 3, 4])
    assert.deepEqual(pageGrid(size, bounds), grid(size, size));
  const q: typeof bounds = [
    { x: 0.2, y: 0.1 },
    { x: 0.8, y: 0.1 },
    { x: 1, y: 0.9 },
    { x: 0, y: 0.9 },
  ];
  const cells = pageGrid(2, q);
  assert.equal(cells.length, 4);
  assert.deepEqual(cells[0][2], cells[3][0]);
  assert.deepEqual(cells[0][1], cells[1][0]);
  assert.deepEqual(cells[0][3], cells[2][0]);
  assert.ok(Math.abs(cells[0][2].x - 0.5) < 1e-6);
  assert.ok(Math.abs(cells[0][2].y - 0.4) < 1e-6);
  assert.throws(() => pageGrid(3, [q[0], q[2], q[1], q[3]]));
});
test("local review keeps weak Yu-Gi-Oh! cards out of consensus and separates Magic numbers", () => {
  const weak = {
    cards: [{ tcg: "yugioh", name: "Other", id: "1" }],
    confidence: 0.73,
    reviewRequired: false,
    diagnostics: {},
  };
  const review = reviewLocalChoice("yugioh", weak);
  assert.equal(review.reviewRequired, true);
  assert.equal(observe(undefined, review).key, "");
  assert.equal(reviewLocalChoice("pokemon", weak), weak);
  assert.equal(
    reviewLocalChoice("yugioh", { ...weak, confidence: 0.75 }).reviewRequired,
    false,
  );
  const cards = ["233", "233", "233", "232", "525", "2"].map(
    (collectorNumber, i) => ({
      id: String(i),
      name: "Shared title",
      tcg: "magic",
      collectorNumber,
    }),
  );
  const original = { ...weak, cards, reviewRequired: true };
  const ordered = reviewLocalChoice("magic", original);
  assert.deepEqual(
    ordered.cards.map((c) => c.id),
    ["0", "3", "4", "5", "1", "2"],
  );
  assert.deepEqual(reviewLocalChoice("magic", ordered), ordered);
  assert.equal(ordered.reviewRequired, true);
  assert.deepEqual(
    reviewLocalChoice("magic", { ...original, reviewRequired: false }).cards,
    cards,
  );
});
test("a replay retains capture scope and exports only completed timings and outcomes", () => {
  const input = {
    image: "data:image/jpeg;base64,/9j/AAAA",
    game: "magic",
    duration: 12,
    expected: "private-label",
    actual: "private-pick",
    diagnostics: { images: ["private-photo"] },
    binder: true,
    automatic: false,
    setCode: "ABC",
  };
  const { frames } = readRecording({ frames: [input] }, "id");
  assert.equal(frames[0].binder, true);
  assert.equal(frames[0].setCode, "ABC");
  for (const bad of [{ binder: "yes" }, { automatic: 1 }, { setCode: {} }])
    assert.throws(() =>
      readRecording({ frames: [{ ...input, ...bad }] }, "id"),
    );
  const scores = [
    {
      outcome: "wrong" as const,
      duration: 150,
      actual: "private-prediction",
      top1: false,
      top5: true,
    },
  ];
  assert.throws(() => replayReport("android", "local", frames, []));
  const report = replayReport("ios", "local", frames, scores);
  assert.equal(report.byGame[0].wrong, 1);
  assert.equal(report.summary.p95, 150);
  assert.equal(report.measurements[0].scoped, true);
  assert.doesNotMatch(JSON.stringify(report), /private|jpeg|ABC|diagnostics/);
});
