// Opt-in release smoke test. Run from the monorepo root with
// pnpm exec tsx tools/scanner-workspace-probe.ts
// Downloads the published web packages and three pinned catalog controls.
// Optional --sessions reads labeled photos locally. No photos are uploaded.
import { recoverOrientation } from "../packages/client-runtime/src/scanner";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import * as ort from "onnxruntime-node";
import sharp from "sharp";
import { parseEmbeddingIndex } from "../frontend/src/lib/scan/embedding-matcher";
import { matchEmbeddingTopK } from "../frontend/src/lib/scan/embedding-search";
import { normalizeRgba } from "../frontend/src/lib/scan/query-color-normalization";
import { PRODUCTION_SCAN_INDEX_ROOT } from "../frontend/src/lib/scan/scan-index-assets";
import {
  applyGalleryPolicy,
  chooseCrop,
  checkDescriptor,
  readIndex,
  verifyModel,
  workspaceChoice,
  type Descriptor,
  type Game,
} from "../frontend/src/lib/scan/workspace-recognition";

const controls = {
  pokemon: {
    id: "base5-1",
    url: "https://assets.tcgdex.net/en/base/base5/1/high.webp",
    sha: "20d463ce21e54e695584c757b1ce6248541fb8d9492ecfcfe2e785967fdfa38c",
  },
  magic: {
    id: "0017051f-bb7d-4f78-b214-02d08a542400",
    url: "https://cards.scryfall.io/normal/front/0/0/0017051f-bb7d-4f78-b214-02d08a542400.jpg?1783909748",
    sha: "e65dc50428eba212571d3a4d69b9f60336cab622f77d007801bc87e8cade1c5e",
  },
  yugioh: {
    id: "80181649",
    url: "https://images.ygoprodeck.com/images/cards/80181649.jpg",
    sha: "a85be83483ff20f616fd256c13add512f9b51da9ff7d185ed68263e91ab11493",
  },
} satisfies Record<Game, { id: string; url: string; sha: string }>;
const games = Object.keys(controls) as Game[];
const assets = (file: string) => PRODUCTION_SCAN_INDEX_ROOT + "/" + file;
async function download(url: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "TCGer/1.0 (scanner release verification)",
      Accept: url.startsWith(PRODUCTION_SCAN_INDEX_ROOT) ? "*/*" : "image/*",
    },
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(url + " returned " + response.status);
  return response.arrayBuffer();
}

// Approximate the browser sampling contract on CPU. This intentionally
// bypasses camera focus and blank checks to expose raw encoder failures.
async function encode(
  session: ort.InferenceSession,
  image: ReturnType<typeof sharp>,
  normalize: boolean,
) {
  const {
    data,
    info: { width, height },
  } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (normalize) normalizeRgba(data);
  const scale = 256 / Math.min(width, height);
  const w = Math.ceil(width * scale),
    h = Math.ceil(height * scale);
  const rgb = await sharp(data, { raw: { width, height, channels: 4 } })
    .removeAlpha()
    .resize(w, h, { fit: "fill", kernel: "linear" })
    .extract({
      width: 224,
      height: 224,
      left: Math.floor((w - 224) / 2),
      top: Math.floor((h - 224) / 2),
    })
    .raw()
    .toBuffer();
  const plane = 224 * 224;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++)
    for (let c = 0; c < 3; c++) input[c * plane + i] = rgb[i * 3 + c] / 255;
  const output = await session.run({
    pixel_values: new ort.Tensor("float32", input, [1, 3, 224, 224]),
  });
  const query = output.embedding.data;
  if (!(query instanceof Float32Array) || query.length !== 384)
    throw new Error("Unexpected embedding");
  const norm = Math.hypot(...query);
  if (!Number.isFinite(norm) || norm < 1e-8)
    throw new Error("Invalid embedding");
  return query.map((value) => value / norm);
}

async function loadGallery(game: Game, entry: Descriptor) {
  checkDescriptor(game, entry);
  const { raw, modelFile, packed } = await readIndex(
    await download(assets(entry.file)),
    entry,
  );
  const model = await download(assets(modelFile));
  await verifyModel(model, modelFile);
  const index = parseEmbeddingIndex(raw, game, packed);
  if (
    index.queryNormalization !== "none" &&
    index.queryNormalization !== "grey-world-autocontrast"
  )
    throw new Error("Update probe for this normalization mode.");
  applyGalleryPolicy(index, game);
  return { index, model, modelFile };
}

async function evaluateViews(
  game: Game,
  session: ort.InferenceSession,
  index: ReturnType<typeof parseEmbeddingIndex>,
  image: ReturnType<typeof sharp>,
) {
  const buffer = await image.png().toBuffer();
  const meta = await sharp(buffer).metadata();
  return chooseCrop(game, async (fraction) => {
    const width = Math.round(meta.width * fraction),
      height = Math.round(meta.height * fraction);
    const crop = sharp(buffer).extract({
      width,
      height,
      left: Math.floor((meta.width - width) / 2),
      top: Math.floor((meta.height - height) / 2),
    });
    const query = await encode(
      session,
      crop,
      index.queryNormalization === "grey-world-autocontrast",
    );
    const matches = matchEmbeddingTopK(query, index, { topK: 10 });
    return { matches, choice: workspaceChoice(game, index, matches) };
  });
}

async function replaySessions(
  root: string,
  manifest: Record<Game, Descriptor>,
) {
  // Only explicit, reviewed labels from the native replay suite are ground truth.
  const swift = await readFile(
    "mobile-apps/ios/TCGer/TCGerTests/DevModeSessionReplayTests.swift",
    "utf8",
  );
  const table = swift.split("let expectedCards:")[1]?.split("\n    ]")[0];
  const labels = Array.from(
    (table ?? "").matchAll(
      /"(scan-session-[\d-]+)\/(frame-\d+\.jpg)": "([^"]+)"/g,
    ),
  );
  if (!labels.length)
    throw new Error("Could not read the native replay labels.");
  for (const game of ["pokemon", "magic"] as const) {
    const { model, index, modelFile } = await loadGallery(game, manifest[game]);
    const encoder = await ort.InferenceSession.create(new Uint8Array(model), {
      intraOpNumThreads: 2,
    });
    const counts = {
      labeled: 0,
      top1Family: 0,
      top5Family: 0,
      correct: 0,
      wrong: 0,
      review: 0,
      missed: 0,
    };
    const times: number[] = [];
    try {
      for (const [, session, file, expected] of labels) {
        const magic = /^[a-f0-9-]{36}$/i.test(expected);
        if (magic !== (game === "magic")) continue;
        const start = performance.now();
        const { matches: list, choice: result } = await evaluateViews(
          game,
          encoder,
          index,
          sharp(join(root, session, file)),
        );
        times.push(performance.now() - start);
        const rank = list.findIndex(
          (m) =>
            m.externalId === expected ||
            m.printings?.some((p) => p.externalId === expected),
        );
        counts.labeled++;
        if (rank === 0) counts.top1Family++;
        if (rank >= 0 && rank < 5) counts.top5Family++;
        if (!result.cards.length) counts.missed++;
        else if (result.reviewRequired) counts.review++;
        else if (result.cards[0].id === expected) counts.correct++;
        else counts.wrong++;
      }
    } finally {
      await encoder.release();
    }
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        game,
        modelFile,
        index: manifest[game].file,
        ...counts,
        medianMs: Math.round(times[Math.ceil(times.length * 0.5) - 1]),
        p95Ms: Math.round(times[Math.ceil(times.length * 0.95) - 1]),
      }),
    );
    if (counts.wrong) process.exitCode = 1;
  }
}

async function run(game: Game, entry: Descriptor, images: Map<Game, Buffer>) {
  const { model, index, modelFile } = await loadGallery(game, entry);
  const image = () => sharp(images.get(game)!);
  const cases = new Map<string, ReturnType<typeof sharp>>();
  for (const other of games) cases.set(other, sharp(images.get(other)!));
  for (const background of ["black", "gray", "white"])
    cases.set(
      background,
      sharp({ create: { width: 400, height: 600, channels: 3, background } }),
    );
  cases.set("blur", image().blur(4));
  cases.set(
    "border",
    image().extend({
      top: 100,
      bottom: 100,
      left: 90,
      right: 90,
      background: "#555555",
    }),
  );
  for (const degrees of [90, 180, 270])
    cases.set("rotate" + degrees, image().rotate(degrees));
  console.log(
    JSON.stringify({
      game,
      index: entry.file,
      modelFile,
      excluded: index.invNorms.filter((n) => n === 0).length,
    }),
  );
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    intraOpNumThreads: 2,
  });
  try {
    for (const [probe, crop] of cases) {
      const { matches, choice } = await evaluateViews(
        game,
        session,
        index,
        crop,
      );
      const recovery = probe.startsWith("rotate")
        ? await recoverOrientation(
            choice,
            async (degrees) =>
              (
                await evaluateViews(
                  game,
                  session,
                  index,
                  image().rotate((Number(probe.slice(6)) + degrees) % 360),
                )
              ).choice,
            new AbortController().signal,
          )
        : undefined;
      const expected =
        probe === game ||
        probe.startsWith("rotate") ||
        probe === "blur" ||
        probe === "border"
          ? controls[game].id
          : null;
      const top = matches[0];
      const eligible = !choice.reviewRequired && choice.cards.length === 1;
      const regression =
        (eligible && choice.cards[0].id !== expected) ||
        (probe === game && !choice.cards.some((card) => card.id === expected));
      console.log(
        JSON.stringify({
          game,
          probe,
          expected,
          top: top?.externalId,
          name: top?.name,
          score: top?.confidence,
          second: matches[1]?.confidence,
          eligible,
          rotation: recovery?.rotation,
          recoveredTop: recovery?.choice.cards[0]?.id,
          reviewRequired: recovery?.choice.reviewRequired,
          correctTop: expected ? top?.externalId === expected : null,
          regression,
        }),
      );
      if (regression) process.exitCode = 1;
    }
  } finally {
    await session.release();
  }
}

async function main() {
  const manifest = JSON.parse(
    new TextDecoder().decode(await download(assets("manifest.json"))),
  );
  if (process.argv[2] === "--sessions") {
    if (!process.argv[3]) throw new Error("Pass the local sessions directory");
    return replaySessions(process.argv[3], manifest.indexes);
  }
  const images = new Map<Game, Buffer>();
  for (const game of games) {
    const { url, sha } = controls[game];
    const data = Buffer.from(await download(url));
    if (createHash("sha256").update(data).digest("hex") !== sha)
      throw new Error(
        "Catalog control changed. Review " +
          game +
          " before comparing results.",
      );
    images.set(game, data);
  }
  for (const game of games) await run(game, manifest.indexes[game], images);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
