import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { unpackGallery } from "../../frontend/src/lib/scan/packed-gallery.mjs";
import { buildPublicationPlan } from "./publish-scan-index.mjs";
import { buildPlan as buildIos } from "./publish-ios-scan-pack.mjs";
import { buildPlan as buildAndroid } from "./publish-android-scan-pack.mjs";
import { checkReleaseSet, nativeGallery } from "./scanner-release.mjs";

const rows = ["First", "Double-Faced Substitute Card", "Third"].map(
  (name, annIndex) => {
    const id = "id" + annIndex;
    const print = {
      cardId: id,
      exactPrintingId: id,
      externalId: id,
      setCode: "one",
      imageURL: "https://example.invalid/img",
      collectorNumber: String(annIndex + 1),
      releaseDate: "2025-05-30",
    };
    return {
      annIndex,
      ...print,
      name,
      game: "magic",
      recognitionFamilyId: id,
      visualIdentityId: id,
      faceSide: "front",
      printings: [print],
    };
  },
);
const matrix = Buffer.concat([1, 2, 3].map((n) => Buffer.alloc(384, n)));
const header = Buffer.alloc(8);
header.writeUInt32LE(3, 0);
header.writeUInt32LE(384, 4);
const native = Buffer.concat([header, matrix]);

test("exclusions remove the corresponding vector and cannot conceal row or header errors", async () => {
  const { metadata, vectorContents } = await nativeGallery(
    "magic",
    rows,
    native,
  );
  assert.deepEqual(
    metadata.map((r) => [r.name, r.annIndex]),
    [
      ["First", 0],
      ["Third", 1],
    ],
  );
  assert.equal(vectorContents.readUInt32LE(0), 2);
  assert.equal(vectorContents[8 + 384], 3);
  assert.equal(vectorContents.length, 8 + 2 * 384);
  await assert.rejects(
    nativeGallery("magic", [rows[0], rows[2], rows[1]], native),
    /annIndex/,
  );
  await assert.rejects(
    nativeGallery("magic", rows, native.subarray(0, -1)),
    /length/,
  );
});

test("all publishers agree on compact and classic galleries, thresholds, IDs and vectors", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "scanner-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const options = {
    game: "magic",
    version: 3,
    prefix: "test",
    modelPackage: join(root, "test.mlpackage"),
    model: join(root, "test.onnx"),
    vectors: join(root, "vectors.bin"),
    metadata: join(root, "metadata.json"),
  };
  await mkdir(options.modelPackage);
  await writeFile(join(options.modelPackage, "Manifest.json"), "{}");
  await writeFile(options.model, "test ONNX");
  await writeFile(options.vectors, native);
  await writeFile(options.metadata, JSON.stringify(rows));
  const entry = {
    file: "magic.json",
    tcg: "magic",
    model: "test",
    version: 3,
    encoder: "arcface",
    total: 3,
    dimension: 384,
  };
  await writeFile(
    join(root, "manifest.json"),
    JSON.stringify({ schema: 1, indexes: { magic: entry }, alternates: [] }),
  );
  await writeFile(
    join(root, entry.file),
    JSON.stringify({
      ...entry,
      entries: rows,
      vectors: matrix.toString("base64"),
      modelUrl: "test.onnx",
      scale: 127,
    }),
  );
  const plan = await buildPublicationPlan({ sourceDir: root, prefix: "test" });
  const web = plan.manifest.indexes.magic;
  const android = (await buildAndroid(options)).manifest;
  const ios = (await buildIos(options)).manifest;
  await checkReleaseSet(web, android, ios);
  assert.equal(web.total, 2);
  const bytes = (file) =>
    gunzipSync(plan.assets.find((a) => a.url === file).contents);
  const json = JSON.parse(bytes(web.file));
  const { raw, packed } = unpackGallery(
    Uint8Array.from(bytes(web.compact.file)).buffer,
  );
  assert.equal(web.compact.bytes, bytes(web.compact.file).length);
  assert.equal(json.thresholds.minSimilarity, 0.7);
  assert.equal(raw.thresholds.minSimilarity, 0.7);
  assert.deepEqual(
    raw.entries.map((e) => e.printings[0].externalId),
    ["id0", "id2"],
  );
  assert.equal(Buffer.from(packed).toString("base64"), json.vectors);
  await assert.rejects(
    buildAndroid({ ...options, strongAcceptanceScore: 0.61 }),
    /matching acceptance/,
  );
  await assert.rejects(
    checkReleaseSet(web, { ...android, strongAcceptanceScore: 0.61 }, ios),
    /thresholds/,
  );
  await assert.rejects(
    checkReleaseSet(web, android, {
      ...ios,
      acceptancePolicy: { ...ios.acceptancePolicy, ambiguityMargin: 0 },
    }),
    /policy/,
  );
  await assert.rejects(
    checkReleaseSet(web, android, {
      ...ios,
      release: { ...ios.release, vectorsSha256: "0".repeat(64) },
    }),
    /drift/,
  );
  await assert.rejects(
    checkReleaseSet({ ...web, modelSha256: "1".repeat(64) }, android, ios),
    /ONNX/,
  );
});
