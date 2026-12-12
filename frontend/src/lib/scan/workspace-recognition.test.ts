import assert from "node:assert/strict";
import {
  PRODUCTION_SCAN_INDEX_ROOT,
  workspaceIndexRoot,
} from "./scan-index-assets";
import sharp from "sharp";
import { isCardBack, filterCardBack } from "@tcg/client-runtime/card-backs";
import { createHash } from "node:crypto";
import test from "node:test";
import { packGallery } from "./packed-gallery.mjs";
import { parseEmbeddingIndex } from "./embedding-matcher";
import { matchEmbeddingTopK } from "./embedding-search";
import {
  backSample,
  hasCardContrast,
  chooseCrop,
  refineMagicReview,
  applyGalleryPolicy,
  checkDescriptor,
  readIndex,
  scannerGame,
  verifyModel,
  workspaceChoice,
} from "./workspace-recognition";

const print = (id: string) => ({
  externalId: id,
  exactPrintingId: id,
  setCode: id,
  setName: null,
  rarity: null,
  imageUrl: null,
  releaseDate: null,
  collectorNumber: "42",
});
const index = parseEmbeddingIndex(
  {
    version: 1,
    kind: "embedding-index",
    model: "fixture",
    dtype: "fp32",
    encoder: "arcface",
    dimension: 2,
    total: 3,
    scale: 127,
    thresholds: { minSimilarity: 0.6, minMargin: 0.01 },
    entries: [
      { ...print("A"), name: "First" },
      { ...print("B"), name: "Shared", printings: [print("B"), print("C")] },
      { ...print("D"), name: "Double-Faced Substitute Card" },
    ],
    vectors: Buffer.from([127, 0, 100, 75, 127, 0]).toString("base64"),
  },
  "magic",
);
applyGalleryPolicy(index, "magic");
const query = new Float32Array([1, 0]);
const [first, second] = matchEmbeddingTopK(query, index);
const ranked = (...scores: number[]) =>
  scores.map((confidence, i) => ({
    ...first,
    confidence,
    externalId: String(i),
    name: "Card " + i,
  }));

test("workspace excludes non-targets and scopes nested printings before taking top K", () => {
  assert.equal(index.invNorms[2], 0);
  assert.equal(first.externalId, "A");
  const family = workspaceChoice("magic", index, [second]);
  assert.equal(family.reviewRequired, true);
  assert.deepEqual(
    family.cards.map((c) => c.id),
    ["B", "C"],
  );
  const matches = matchEmbeddingTopK(query, index, {
    topK: 1,
    setCodeHint: " c ",
  });
  const exact = workspaceChoice("magic", index, matches);
  assert.equal(exact.reviewRequired, false);
  assert.deepEqual(
    exact.cards.map((c) => [c.id, c.setCode, c.collectorNumber]),
    [["C", "C", "42"]],
  );
  assert.deepEqual(
    matchEmbeddingTopK(query, index, { setCodeHint: "missing" }),
    [],
  );
});

test("workspace honors the stricter score and ambiguity thresholds, focus and binder title gate", () => {
  assert.equal(index.queryNormalization, "grey-world-autocontrast");
  assert.equal(
    workspaceChoice("pokemon", index, ranked(0.65)).reviewRequired,
    false,
  );
  assert.equal(
    workspaceChoice("magic", index, ranked(0.699)).reviewRequired,
    true,
  );
  assert.equal(
    workspaceChoice("yugioh", index, ranked(0.64)).reviewRequired,
    true,
  );
  assert.equal(
    workspaceChoice("magic", index, ranked(0.7)).reviewRequired,
    false,
  );
  assert.equal(
    workspaceChoice("magic", index, ranked(0.95), true).reviewRequired,
    true,
  );
  assert.equal(
    workspaceChoice("magic", index, ranked(0.95), false, undefined, {
      sharp: false,
      focusVariance: 20,
    }).reviewRequired,
    true,
  );
  const strict = {
    ...index,
    thresholds: { ...index.thresholds, minSimilarity: 0.83 },
  };
  assert.equal(
    workspaceChoice("magic", strict, ranked(0.8)).reviewRequired,
    true,
  );
  const near = workspaceChoice("magic", index, ranked(0.83, 0.79));
  assert.equal(near.reviewRequired, true);
  assert.equal(near.cards.length, 2);
  const far = workspaceChoice("magic", index, ranked(0.83, 0.74));
  assert.equal(far.reviewRequired, false);
  assert.equal(far.cards.length, 1);
});

test("weak and degenerate results never qualify, even in a single-set gallery", () => {
  for (const matches of [[], ranked(0.54), ranked(0.994, 0.989)]) {
    const result = workspaceChoice(
      "pokemon",
      index,
      matches.slice(0, 1),
      false,
      matches,
    );
    assert.deepEqual(result.cards, []);
    assert.equal(result.clearFrame, true);
    assert.equal(result.reviewRequired, true);
  }
});

test("a package must have a supported game, pinned model and matching decoded index", async () => {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer;
  const key = (buffer: ArrayBuffer, ext: string) =>
    "objects/" +
    createHash("sha256").update(new Uint8Array(buffer)).digest("hex") +
    "." +
    ext;
  const model = bytes("model"),
    modelUrl = key(model, "onnx");
  const raw = {
    version: 1,
    tcg: "pokemon" as const,
    model: "fixture",
    encoder: "arcface",
    dimension: 384,
    total: 1,
  };
  const content = (url: string) =>
    bytes(
      JSON.stringify({
        ...raw,
        kind: "embedding-index",
        scale: 127,
        entries: [{ name: "A", externalId: "a" }],
        vectors: Buffer.alloc(384, 1).toString("base64"),
        modelUrl: url,
      }),
    );
  const json = content(modelUrl);
  const entry = { ...raw, bytes: json.byteLength, file: key(json, "json") };
  checkDescriptor("pokemon", entry);
  assert.throws(() => scannerGame("unknown"));
  assert.throws(() => checkDescriptor("magic", entry));
  assert.throws(() =>
    checkDescriptor("pokemon", { ...entry, file: "../other" }),
  );
  assert.equal((await readIndex(json, entry)).modelFile, modelUrl);
  const binary = packGallery(
    JSON.parse(new TextDecoder().decode(json)),
    new Int8Array(384).fill(-2),
  );
  const compact = {
    ...entry,
    file: key(binary, "bin"),
    bytes: binary.byteLength,
  };
  checkDescriptor("pokemon", compact);
  const parsed = await readIndex(binary, compact);
  assert.equal(parsed.raw.entries[0].externalId, "a");
  assert.equal(parsed.packed?.[383], -2);
  await assert.rejects(readIndex(binary.slice(8), compact), /SHA-256/);
  new Uint8Array(binary)[0] = 0;
  await assert.rejects(
    readIndex(binary, { ...compact, file: key(binary, "bin") }),
    /Invalid scanner package/,
  );
  await verifyModel(model, modelUrl);
  await assert.rejects(verifyModel(bytes("other"), modelUrl), /SHA-256/);
  await assert.rejects(readIndex(json, { ...entry, total: 2 }), /total/);
  const untrusted = content("https://example.org/" + modelUrl);
  await assert.rejects(
    readIndex(untrusted, {
      ...entry,
      bytes: untrusted.byteLength,
      file: key(untrusted, "json"),
    }),
    /Incompatible/,
  );
  new Uint8Array(json)[0] = 0;
  await assert.rejects(readIndex(json, entry), /SHA-256/);
});

test("self-hosted workspaces bypass the Docker API gateway and honor custom mirrors", () => {
  assert.equal(
    workspaceIndexRoot("http://localhost:3003", ""),
    "/workspace/scan-index",
  );
  assert.equal(
    workspaceIndexRoot("https://library.example", PRODUCTION_SCAN_INDEX_ROOT),
    "/workspace/scan-index",
  );
  assert.equal(
    workspaceIndexRoot("https://tcger.ahmadjalil.com", ""),
    PRODUCTION_SCAN_INDEX_ROOT,
  );
  assert.equal(
    workspaceIndexRoot("https://library.example", "/my-mirror/"),
    "/my-mirror",
  );
});

test("nearly flat frames and isolated noise cannot get a scanner vote", () => {
  const pixels = new Float32Array(96 * 96).fill(76);
  assert.equal(hasCardContrast(pixels), false);
  pixels[25] = 255;
  pixels[0] = 0;
  assert.equal(hasCardContrast(pixels), false);
  pixels.fill(85, 50, 1000);
  assert.equal(hasCardContrast(pixels), false);
  pixels.fill(96, 50, 1000);
  assert.equal(hasCardContrast(pixels), true);
});

test("a crop retry needs corroboration without a close rival", async () => {
  const view = (id: string, score: number) => {
    const matches = [
      { ...first, externalId: id, printings: undefined, confidence: score },
    ];
    return { matches, choice: workspaceChoice("magic", index, matches) };
  };
  const run = async (a: number, b: string, c: string) => {
    const views = [view("a", a), view(b, 0.74), view(c, 0.79)];
    return chooseCrop("magic", async () => views.shift()!);
  };
  const corrected = await run(0.71, "b", "b");
  assert.equal(corrected.choice.cards[0].id, "b");
  assert.equal(corrected.choice.reviewRequired, false);
  assert.equal((await run(0.77, "b", "b")).choice.reviewRequired, true);
  assert.equal((await run(0.71, "a", "b")).choice.reviewRequired, true);
  let calls = 0;
  for (const game of ["magic", "yugioh"] as const)
    await chooseCrop(game, async () => {
      calls++;
      return view("a", game === "magic" ? 0.94 : 0.67);
    });
  assert.equal(calls, 2);
});

test("known card backs override a strong local pick at every angle without exposing thumbnails", async () => {
  for (const image of [
    "dragonball.jpg",
    "lorcana.png",
    "magic.png",
    "onepiece.jpg",
    "pokemon.png",
    "yugioh.png",
  ]) {
    const path = new URL(
      "../../../public/card-backs/" + image,
      import.meta.url,
    );
    for (const angle of [0, 90, 180, 270]) {
      const jpeg = await sharp(path.pathname)
        .rotate(angle)
        .flatten({ background: "black" })
        .resize(600, 850, { fit: "fill" })
        .jpeg({ quality: 82 })
        .toBuffer();
      const pixels = await sharp(jpeg)
        .extract({ left: 8, top: 12, width: 584, height: 826 })
        .resize(96, 96, { fit: "fill" })
        .removeAlpha()
        .raw()
        .toBuffer();
      const gray = Float32Array.from(
        { length: 96 * 96 },
        (_, i) =>
          pixels[3 * i] * 0.299 +
          pixels[3 * i + 1] * 0.587 +
          pixels[3 * i + 2] * 0.114,
      );
      const sample = backSample(gray);
      assert.equal(isCardBack(sample), true, image + " at " + angle);
      const pick = filterCardBack({
        ...workspaceChoice("magic", index, ranked(0.98)),
        backSample: sample,
      });
      assert.equal("backSample" in pick, false);
      assert.equal(pick.reviewRequired, true);
      assert.deepEqual(pick.cards, []);
      assert.equal(pick.clearFrame, false);
    }
  }
});

test("ordinary textured frames remain eligible and native samples are discarded", () => {
  const strong = workspaceChoice("pokemon", index, ranked(0.94));
  for (const sample of [
    [],
    Array(100).fill(77),
    Array.from({ length: 100 }, (_, i) => (i % 2) * 210),
    Array.from({ length: 100 }, (_, i) => i * 2),
  ]) {
    assert.deepEqual(filterCardBack({ ...strong, backSample: sample }), strong);
  }
  assert.deepEqual(filterCardBack(strong), strong);
});

test("punctuation variants stay reviewable while genuinely different high-scoring names are rejected", () => {
  const matches = ranked(0.991, 0.99).map((item, i) => ({
    ...item,
    name: i ? "Cheerleader’s Cheer" : "Cheerleader's Cheer",
    externalId: i ? "hgss2-71" : "col1-76",
  }));
  const both = workspaceChoice("pokemon", index, matches);
  assert.deepEqual(
    both.cards.map((c) => c.id),
    ["col1-76", "hgss2-71"],
  );
  assert.equal(both.reviewRequired, true);
  const hinted = workspaceChoice(
    "pokemon",
    index,
    matches.slice(0, 1),
    false,
    matches,
  );
  assert.equal(hinted.reviewRequired, true);
  const unrelated = workspaceChoice("pokemon", index, [
    ...matches,
    ...ranked(0.92),
  ]);
  assert.deepEqual(unrelated.cards, []);
});

test("Magic review can use original colors and a printed title without changing automatic decisions", async () => {
  const view = (matches: ReturnType<typeof ranked>) => ({
    matches,
    choice: workspaceChoice("magic", index, matches),
  });
  const uncertain = view(ranked(0.65, 0.64));
  const alternative = ranked(0.66, 0.65, 0.56);
  const result = await refineMagicReview(
    uncertain,
    async () => view(alternative),
    async () => "Card 2",
  );
  assert.equal(result.cards[0].id, "2");
  assert.equal(result.reviewRequired, true);
  assert.deepEqual(
    result.cards.map((c) => c.id),
    ["2", "0", "1"],
  );
  for (const title of ["Card 1\nCard 2", "Card 20", "partial"])
    assert.equal(
      await refineMagicReview(
        uncertain,
        async () => view(alternative),
        async () => title,
      ),
      uncertain.choice,
    );
  const below = view(ranked(0.66, 0.65, 0.54));
  assert.equal(
    await refineMagicReview(
      uncertain,
      async () => below,
      async () => "Card 2",
    ),
    uncertain.choice,
  );
  const strong = ranked(0.97);
  strong[0].externalId = "new";
  strong[0].name = "New";
  const recovered = await refineMagicReview(uncertain, async () =>
    view(strong),
  );
  assert.equal(recovered.cards[0].id, "new");
  assert.equal(recovered.reviewRequired, true);
  for (const initial of [
    view(ranked(0.981, 0.968)),
    view(ranked(0.92)),
    view([]),
  ]) {
    assert.equal(
      await refineMagicReview(initial, async () => {
        throw Error("unexpected retry");
      }),
      initial.choice,
    );
  }
  assert.equal(
    await refineMagicReview(uncertain, async () => view(ranked(0.99, 0.98))),
    uncertain.choice,
  );
});

test("same-title alternatives include more collector numbers and respect a scoped gallery", async () => {
  const matches = ranked(0.88, 0.8, 0.64).map((m, i) => ({
    ...m,
    name: "Same",
    recognitionFamilyId: String(i),
    printings: (i === 0
      ? ["233", "233", "233", "232"]
      : i === 1
        ? ["233"]
        : ["525", "2"]
    ).map((collectorNumber, j) => ({ ...print(i + "-" + j), collectorNumber })),
  }));
  const initial = { matches, choice: workspaceChoice("magic", index, matches) };
  const choice = await refineMagicReview(initial, async () => initial);
  assert.deepEqual(
    choice.cards.slice(0, 4).map((c) => c.collectorNumber),
    ["233", "232", "525", "2"],
  );
  assert.equal(choice.cards.length, 7);
  assert.equal(choice.reviewRequired, true);
  const scoped = matchEmbeddingTopK(query, index, { setCodeHint: "C" });
  const forced = {
    matches: scoped,
    choice: workspaceChoice("magic", index, scoped, true),
  };
  assert.deepEqual(
    (await refineMagicReview(forced, async () => forced)).cards.map(
      (c) => c.id,
    ),
    ["C"],
  );
});

test("a weak Yu-Gi-Oh! hit stays in review even when isolated in a set", () => {
  const pick = workspaceChoice("yugioh", index, ranked(0.73));
  assert.equal(pick.cards.length, 1);
  assert.equal(pick.reviewRequired, true);
  assert.equal(
    workspaceChoice("yugioh", index, ranked(0.75)).reviewRequired,
    false,
  );
});
