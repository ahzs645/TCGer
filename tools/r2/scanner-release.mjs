import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { loadGalleryExclusions, loadAcceptancePolicy } from "./lib.mjs";

const policyDigest = (policy) =>
  digest(
    JSON.stringify(
      Object.keys(policy)
        .sort()
        .map((key) => [key, policy[key]]),
    ),
  );
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Row indices are positional. Validate them before filtering so a misaligned
// input can never be "fixed" by assigning new ordinals to the wrong vectors.
export async function filterGallery(game, rows, vectors, dimension) {
  if (
    !rows.length ||
    !Number.isSafeInteger(dimension) ||
    dimension <= 0 ||
    vectors.length !== rows.length * dimension
  )
    throw new Error("Gallery vector length mismatch");
  const { excludes } = await loadGalleryExclusions(game);
  const kept = [];
  const indices = [];
  for (const [index, row] of rows.entries()) {
    if (row.annIndex != null && row.annIndex !== index)
      throw new Error("Gallery annIndex mismatch at " + index);
    if (excludes(row.name)) continue;
    indices.push(index);
    kept.push({ ...row, annIndex: kept.length });
  }
  if (!kept.length)
    throw new Error("Gallery exclusions removed every reference");
  if (kept.length === rows.length) return { rows, vectors };
  const filtered = Buffer.alloc(kept.length * dimension);
  indices.forEach((source, dest) =>
    vectors.copy(
      filtered,
      dest * dimension,
      source * dimension,
      (source + 1) * dimension,
    ),
  );
  return { rows: kept, vectors: filtered };
}

export async function nativeGallery(game, metadata, bytes) {
  if (bytes.length < 8 || bytes.readUInt32LE(0) !== metadata.length)
    throw new Error("Packed vectors do not match metadata");
  metadata.forEach((row, i) => {
    if (row.annIndex !== i || row.game?.toLowerCase() !== game)
      throw new Error("Invalid native scanner row or annIndex at " + i);
  });
  const dimension = bytes.readUInt32LE(4);
  const { rows, vectors } = await filterGallery(
    game,
    metadata,
    bytes.subarray(8),
    dimension,
  );
  const packed = Buffer.concat([bytes.subarray(0, 8), vectors]);
  packed.writeUInt32LE(rows.length, 0);
  return {
    metadata: rows,
    vectorContents: packed,
    metadataContents: Buffer.from(JSON.stringify(rows)),
  };
}

export async function releaseContract(game, policy, rows, vectors) {
  const { patterns } = await loadGalleryExclusions(game);
  // Hash shared provider IDs and their order. Metadata uses different field
  // names on web and native, while the int8 matrix is byte-identical.
  const ids = rows.map((row) =>
    (row.printings?.length ? row.printings : [row]).map(
      (p) => p.exactPrintingId ?? p.cardId ?? p.externalId,
    ),
  );
  if (ids.some((row) => row.some((id) => !id)))
    throw new Error("Missing gallery printing ID");
  return {
    schema: "tcger-scanner-release-v1",
    game,
    policySha256: policyDigest(policy),
    exclusionsSha256: digest(JSON.stringify(patterns.map((p) => p.source))),
    printingIdsSha256: digest(JSON.stringify(ids)),
    vectorsSha256: digest(vectors),
  };
}

// Compare candidate manifests locally. Core ML has a different binary
// format, so byte parity of the encoder applies only to Android and web.
export async function checkReleaseSet(web, android, ios) {
  const game = web?.tcg;
  if (
    !game ||
    web.release?.schema !== "tcger-scanner-release-v1" ||
    web.release.game !== game
  )
    throw new Error("Missing web release policy");
  const policy = await loadAcceptancePolicy(game);
  const { patterns } = await loadGalleryExclusions(game);
  const expected = policyDigest(policy);
  const hash = /^[a-f0-9]{64}$/;
  if (
    web.release.policySha256 !== expected ||
    web.release.exclusionsSha256 !==
      digest(JSON.stringify(patterns.map((p) => p.source)))
  )
    throw new Error("Scanner release differs from the repository policy");
  if (
    !hash.test(web.release.printingIdsSha256) ||
    !hash.test(web.release.vectorsSha256) ||
    !hash.test(web.modelSha256) ||
    web.modelSha256 !== android.model?.sha256
  )
    throw new Error("Missing release hashes or ONNX models disagree");
  if (
    android.strongAcceptanceScore !== policy.strongAcceptanceScore ||
    android.ambiguityMargin !== policy.ambiguityMargin
  )
    throw new Error("Android legacy thresholds disagree");
  if (
    !Number.isSafeInteger(web.total) ||
    web.total < 1 ||
    !Number.isSafeInteger(web.printingTotal) ||
    web.printingTotal < web.total ||
    web.dimension !== 384
  )
    throw new Error("Invalid web release shape");
  for (const entry of [web, android, ios]) {
    if (
      entry.encoder !== "arcface" ||
      !entry.acceptancePolicy ||
      policyDigest(entry.acceptancePolicy) !== expected
    )
      throw new Error("Platform acceptance policy mismatch");
    for (const [key, value] of Object.entries(web.release)) {
      if (entry.release?.[key] !== value)
        throw new Error("Scanner release drift in " + key);
    }
  }
  for (const platform of [android, ios]) {
    if (
      platform.cardCount !== web.total ||
      platform.printingCount !== web.printingTotal ||
      platform.dimension !== web.dimension ||
      platform.game !== game
    )
      throw new Error("Scanner release shape mismatch");
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const paths = process.argv.slice(2);
  if (paths.length !== 3)
    throw new Error(
      "Usage: node tools/r2/scanner-release.mjs web.json android.json ios.json",
    );
  const [web, android, ios] = await Promise.all(
    paths.map(async (path) => JSON.parse(await readFile(path, "utf8"))),
  );
  await checkReleaseSet(web.indexes?.[android.game] ?? web, android, ios);
  console.log("Scanner release manifests agree for " + android.game);
}

export async function prepareBrowserGallery(artifact) {
  const game = artifact.tcg;
  const policy = await loadAcceptancePolicy(game);
  const source = Buffer.from(artifact.vectors, "base64");
  const { rows, vectors } = await filterGallery(
    game,
    artifact.entries,
    source,
    artifact.dimension,
  );
  artifact.entries = rows;
  artifact.total = rows.length;
  artifact.printingTotal = rows.reduce(
    (n, r) => n + (r.printings?.length || 1),
    0,
  );
  artifact.excludedRows =
    (artifact.excludedRows ?? 0) +
    (source.length - vectors.length) / artifact.dimension;
  artifact.vectors = vectors.toString("base64");
  artifact.acceptancePolicy = policy;
  artifact.thresholds = {
    minSimilarity: policy.strongAcceptanceScore,
    minMargin: policy.ambiguityMargin,
    minVerifiedSimilarity: policy.evidenceFloor,
  };
  artifact.release = await releaseContract(game, policy, rows, vectors);
  return vectors;
}
