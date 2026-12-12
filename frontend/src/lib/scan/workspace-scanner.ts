import { isCardBack, rejectedBack } from "@tcg/client-runtime/card-backs";
import { checkOcr, ocrAssets, offlineText } from "./workspace-ocr";
import { packGallery } from "./packed-gallery.mjs";
import Dexie, { type Table } from "dexie";
import * as ort from "onnxruntime-web/wasm";
import type { DeviceScanner } from "@tcg/client-runtime/library";
import {
  computeGrayDownsample,
  computeFocusVariance,
  DEFAULT_QUALITY_GATE,
} from "./quality-gate";
import { readCaptureCanvas } from "./capture-warp";
import {
  computeEmbeddingFromCanvas,
  createArcFaceEncoder,
  parseEmbeddingIndex,
  type EmbeddingIndexArtifact,
} from "./embedding-matcher";
import { matchEmbeddingTopK } from "./embedding-search";
import { createEmbeddingSearchClient } from "./embedding-search-client";
import { workspaceIndexRoot, scanIndexAssetUrl } from "./scan-index-assets";
import {
  applyGalleryPolicy,
  backSample,
  chooseCrop,
  hasCardContrast,
  checkDescriptor,
  games,
  readIndex,
  refineMagicReview,
  scannerGame,
  verifyModel,
  workspaceChoice,
  type Descriptor,
  type Game,
} from "./workspace-recognition";

const runtimeUrl = new URL(
  "onnxruntime-web/ort-wasm-simd-threaded.wasm",
  import.meta.url,
).href;
type Package = { index: ArrayBuffer; model: ArrayBuffer };
type Status = Descriptor & { runtime: string; size: number };
const db = new Dexie("tcger-workspace-scanner") as Dexie & {
  status: Table<Status, Game>;
  packages: Table<Package, Game>;
  runtime: Table<ArrayBuffer, string>;
};
db.version(1).stores({ status: "tcg", packages: "", runtime: "" });

type Active = Awaited<ReturnType<typeof prepare>>;
let active: Active | undefined;
// Switching games, verifying and deleting must not release a session mid-frame.
let queue = Promise.resolve();
function serial<T>(task: () => Promise<T>) {
  const result = queue.then(task);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

async function prepare(
  { tcg: game, file }: Descriptor,
  raw: EmbeddingIndexArtifact,
  model: ArrayBuffer,
  runtime: ArrayBuffer,
  packed?: Int8Array,
) {
  const index = parseEmbeddingIndex(raw, game, packed);
  applyGalleryPolicy(index, game);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = runtime;
  const encoder = await createArcFaceEncoder(ort, new Uint8Array(model));
  let worker =
    typeof Worker === "undefined" ? undefined : createEmbeddingSearchClient();
  async function search(query: Float32Array, setCodeHint = "") {
    const options = { setCodeHint, topK: 10 };
    if (worker) {
      try {
        return await worker.search(query, [index], options);
      } catch {
        // An offline tab may lack the worker chunk. Keep the same local search.
        worker.dispose();
        worker = undefined;
      }
    }
    return matchEmbeddingTopK(query, index, options);
  }
  async function release() {
    worker?.dispose();
    await encoder.release();
  }
  try {
    const probe = document.createElement("canvas");
    probe.width = probe.height = 224;
    const query = await encoder.embed(probe);
    if (query.length !== index.dimension || !query.every(Number.isFinite)) {
      throw new Error("Unexpected scanner model output.");
    }
    await search(query);
    return { game, file, index, encoder, search, release };
  } catch (error) {
    await release();
    throw error;
  }
}

async function download(url: string, signal?: AbortSignal) {
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error("Scanner download failed (HTTP " + response.status + ").");
  return response;
}

type InstallOptions = Partial<
  NonNullable<Parameters<DeviceScanner["diagnostics"]>[2]>
>;
async function install(game: Game, { signal, progress }: InstallOptions = {}) {
  signal?.throwIfAborted();
  const root = workspaceIndexRoot(location.origin);
  progress?.("Checking available version…");
  const manifest = await (
    await download(scanIndexAssetUrl("manifest.json", root), signal)
  ).json();
  const published: Descriptor = manifest?.indexes?.[game];
  const entry = published?.compact
    ? {
        ...published,
        file: published.compact.file,
        bytes: published.compact.bytes,
      }
    : published;
  checkDescriptor(game, entry);
  progress?.(
    "Downloading and checking " + Math.ceil(entry.bytes / 1e6) + " MB index…",
  );
  const index = await (
    await download(scanIndexAssetUrl(entry.file, root), signal)
  ).arrayBuffer();
  const { raw, modelFile, packed } = await readIndex(index, entry);
  progress?.("Downloading and checking the ArcFace model…");
  const model = await (
    await download(scanIndexAssetUrl(modelFile, root), signal)
  ).arrayBuffer();
  await verifyModel(model, modelFile);
  progress?.("Preparing offline recognition…");
  const runtime =
    (await db.runtime.get(runtimeUrl)) ??
    (await (await download(runtimeUrl, signal)).arrayBuffer());
  signal?.throwIfAborted();
  progress?.("Verifying offline collector OCR…");
  const ocr = await Promise.all(
    ocrAssets.map(async ({ url, sha }) => {
      const cached = await db.runtime.get(sha);
      if (cached && (await checkOcr(cached, sha).catch(() => false)))
        return cached;
      return checkOcr(await (await download(url, signal)).arrayBuffer(), sha);
    }),
  );
  signal?.throwIfAborted();
  const next = await prepare(entry, raw, model, runtime, packed);
  try {
    signal?.throwIfAborted();
    // Legacy releases still serve JSON. Keep only text and raw vectors on
    // disk, with a new content hash for verification on the next launch.
    const stored = packed ? index : packGallery(raw, next.index.vectors);
    if (!packed) {
      const digest = await crypto.subtle.digest("SHA-256", stored);
      next.file =
        "objects/" +
        Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("") +
        ".bin";
    }
    await db.transaction("rw", db.status, db.packages, db.runtime, async () => {
      await db.packages.put({ index: stored, model }, game);
      await db.runtime.clear();
      await db.runtime.put(runtime, runtimeUrl);
      await db.runtime.bulkPut(
        ocr,
        ocrAssets.map((a) => a.sha),
      );
      await db.status.put({
        ...entry,
        file: next.file,
        bytes: stored.byteLength,
        runtime: runtimeUrl,
        size: stored.byteLength + model.byteLength,
      });
      signal?.throwIfAborted();
    });
  } catch (error) {
    await next.release();
    throw error;
  }
  const previous = active;
  active = next;
  await previous?.release();
}

async function load(game: Game, verify = false) {
  const entry = await db.status.get(game);
  if (!entry)
    throw new Error(
      "Download and verify the " + game + " model before scanning.",
    );
  if (entry.runtime !== runtimeUrl)
    throw new Error("Refresh the scanner download for this app version.");
  if (!verify && active?.game === game && active.file === entry.file)
    return active;
  checkDescriptor(game, entry);
  const stored = await db.packages.get(game);
  const runtime = await db.runtime.get(runtimeUrl);
  if (!stored || !runtime)
    throw new Error("Incomplete scanner package. Download it again.");
  const { raw, modelFile, packed } = await readIndex(stored.index, entry);
  await verifyModel(stored.model, modelFile);
  await active?.release();
  active = undefined;
  active = await prepare(entry, raw, stored.model, runtime, packed);
  return active;
}

async function ocrBytes() {
  return Promise.all(
    ocrAssets.map(async ({ sha }) => {
      const bytes = await db.runtime.get(sha);
      if (!bytes)
        throw new Error("Refresh your download for offline collector OCR.");
      return checkOcr(bytes, sha);
    }),
  );
}

export const scanner = {
  diagnostics(installGame, verify, options) {
    return serial(async () => {
      if (installGame) await install(scannerGame(installGame), options);
      const models: Record<string, { installed: boolean; summary: string }> =
        {};
      for (const game of games) {
        options?.signal.throwIfAborted();
        const entry = await db.status.get(game);
        if (!entry) {
          models[game] = {
            installed: false,
            summary: "Download once to scan offline in this workspace.",
          };
        } else if (entry.runtime !== runtimeUrl) {
          models[game] = {
            installed: true,
            summary: "Refresh this download for the current app version.",
          };
        } else {
          if (verify) await load(game, true);
          models[game] = {
            installed: true,
            summary:
              "Available offline · v" +
              entry.version +
              " · " +
              entry.total.toLocaleString() +
              " references · " +
              Math.ceil(entry.size / 1e6) +
              " MB",
          };
        }
      }
      return models;
    });
  },
  recognize(_uri, gameName, setCode, options) {
    return serial(async () => {
      const game = scannerGame(gameName);
      const file = options?.file;
      if (!file) throw new Error("Select a local scanner photo.");
      options.signal.throwIfAborted();
      const { index, encoder, search } = await load(game);
      const canvas = await readCaptureCanvas(file);
      options.signal.throwIfAborted();
      const gray = computeGrayDownsample(canvas);
      const focusVariance = computeFocusVariance(gray);
      const quality = {
        focusVariance,
        sharp: focusVariance >= DEFAULT_QUALITY_GATE.minFocusVariance,
      };
      // Solid crops can score above 0.98 against a Pokémon reference.
      // A narrow set hint can hide the competing names from hub rejection.
      if (quality.focusVariance < 1 || !hasCardContrast(gray)) {
        return {
          cards: [],
          confidence: 0,
          reviewRequired: true,
          clearFrame: true,
          diagnostics: { reason: "blank", ...quality },
        };
      }
      if (isCardBack(backSample(gray))) return rejectedBack();
      const evaluate = async (
        fraction: number,
        normalization = index.queryNormalization,
      ) => {
        options.signal.throwIfAborted();
        let crop = canvas;
        if (fraction !== 1) {
          crop = document.createElement("canvas");
          crop.width = Math.round(canvas.width * fraction);
          crop.height = Math.round(canvas.height * fraction);
          const left = Math.floor((canvas.width - crop.width) / 2);
          const top = Math.floor((canvas.height - crop.height) / 2);
          crop.getContext("2d")!.drawImage(canvas, -left, -top);
        }
        const query = await computeEmbeddingFromCanvas(
          crop,
          normalization,
          encoder.embed,
        );
        if (!query) throw new Error("Scanner model is unavailable.");
        options.signal.throwIfAborted();
        const global = await search(query);
        const matches = setCode.trim() ? await search(query, setCode) : global;
        return {
          matches,
          choice: workspaceChoice(
            game,
            index,
            matches,
            options.binder,
            global,
            quality,
          ),
        };
      };
      const view = await chooseCrop(game, evaluate);
      if (
        game !== "magic" ||
        options.automatic ||
        index.queryNormalization !== "grey-world-autocontrast"
      )
        return view.choice;
      const readTitle = async () => {
        try {
          return await offlineText(
            canvas,
            game,
            await ocrBytes(),
            options.signal,
            "title",
          );
        } catch {
          // Optional title evidence must not make a manual scan unavailable.
          options.signal.throwIfAborted();
          return "";
        }
      };
      const choice = await refineMagicReview(
        view,
        () => evaluate(1, "none"),
        options.binder ? undefined : readTitle,
      );
      options.signal.throwIfAborted();
      return choice;
    });
  },
  footer(photo, gameName, signal) {
    return serial(async () => {
      const game = scannerGame(gameName);
      signal.throwIfAborted();
      const assets = await ocrBytes();
      return offlineText(
        await readCaptureCanvas(photo.file),
        game,
        assets,
        signal,
        "footer",
      );
    });
  },
  remove(gameName: string) {
    return serial(async () => {
      const game = scannerGame(gameName);
      await db.transaction(
        "rw",
        db.status,
        db.packages,
        db.runtime,
        async () => {
          await db.status.delete(game);
          await db.packages.delete(game);
          if (!(await db.status.count())) await db.runtime.clear();
        },
      );
      if (active?.game === game) {
        await active.release();
        active = undefined;
      }
    });
  },
} satisfies DeviceScanner;
