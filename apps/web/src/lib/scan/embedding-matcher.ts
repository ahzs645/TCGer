// @tcger-feature {"id":"scanner.model.arcface","platform":"web","status":"implemented"}
// @tcger-feature {"id":"scanner.model.dinov2","platform":"web","status":"partial","limitation":"DINOv2 browser paths exist, but production model, gate, and acceptance parity remain incomplete."}
// @tcger-feature {"id":"scanner.model.queryNormalization","platform":"web","status":"partial","limitation":"Grey-world autocontrast and the raw + normalized blend run on the canvas crop for ArcFace indexes, using the built-in per-game default (Magic) because the published browser index does not carry the acceptance policy. The connected workspace uses the same canvas path. Canvas resampling still differs from the native resize."}

/**
 * Browser-side embedding matcher (client-side, no server in the recognition path).
 *
 * ArcFace uses ONNX Runtime Web with the training crop and pixel layout.
 * Legacy CLIP and DINOv2 indexes use Transformers.js. The caller resolves
 * matching artwork into exact printings using the available evidence.
 *
 * The reference index is int8-quantised (value*scale, scale=127). Cosine is
 * computed directly over the packed bytes: because the query vector is
 * L2-normalised, cosine = dot(query, int8Entry) / ||int8Entry||, and the int8
 * scale cancels — so we only precompute each entry's inverse norm once.
 */

import { getContext2d } from "./canvas-utils";
import { scanIndexAssetUrl } from "./scan-index-assets";
import type { BrowserVideoScanCandidate } from "./scan-types";
import type { CardScanPrinting } from "@/lib/api/scan";
import type { TcgCode } from "@/types/card";

// ---------- types ----------

/** Encoder family — determines model class + how the vector is read. */
export type EncoderKind = "clip" | "dinov2" | "arcface";

/**
 * Accept thresholds are an operating point on ONE encoder's score
 * distribution, so they travel inside the index artifact (version 2) and can
 * never mismatch the vectors. Absent (version-1 artifacts) they fall back to
 * DEFAULT_EMBEDDING_MATCH_THRESHOLDS, which are DINOv2-scale.
 */
export interface EmbeddingMatchThresholds {
  minSimilarity: number;
  minVerifiedSimilarity: number;
  minMargin: number;
}

export interface EmbeddingIndexEntry {
  collectorNumber?: string | null;
  externalId: string;
  name: string;
  setCode: string | null;
  setName: string | null;
  rarity: string | null;
  imageUrl: string | null;
  recognitionFamilyId?: string | null;
  exactPrintingId?: string | null;
  releaseDate?: string | null;
  printings?: CardScanPrinting[];
}

export interface EmbeddingIndex {
  model: string;
  dtype: string;
  encoder: EncoderKind;
  dimension: number;
  tcg: TcgCode;
  scale: number;
  total: number;
  printingTotal?: number;
  entries: EmbeddingIndexEntry[];
  /** Packed int8 vectors, row-major [total * dimension]. */
  vectors: Int8Array;
  /** Per-entry 1/||vector|| precomputed from the int8 rows (length = total). */
  invNorms: Float32Array;
  /** Operating point calibrated to this index's encoder. */
  thresholds: EmbeddingMatchThresholds;
  /** For self-hosted ONNX encoders (arcface): URL of the model file. */
  modelUrl: string | null;
  /** Optional content-addressed rejection gate published with this bundle. */
  gateUrl: string | null;
  /**
   * Colour normalization applied to every query crop before the encoder
   * (see query-color-normalization.ts). Absent means raw queries.
   */
  queryNormalization?: QueryNormalization;
}

export {
  embeddingModelKey,
  embeddingIndexesShareModel,
  DEFAULT_EMBEDDING_MATCH_THRESHOLDS,
  embeddingEntryMatchesExternalIds,
  restrictEmbeddingIndexToExternalIds,
  matchEmbeddingTopK,
  matchEmbeddingShardsTopK,
  resolveEmbeddingPrintingCandidates,
} from "./embedding-search";
export type { EmbeddingMatchOptions } from "./embedding-search";
import {
  embeddingModelKey,
  DEFAULT_EMBEDDING_MATCH_THRESHOLDS,
} from "./embedding-search";
import type { EmbeddingMatchOptions } from "./embedding-search";
import {
  blendEmbeddings,
  builtinQueryNormalization,
  normalizeRgba,
  parseQueryNormalization,
  queryRenderings,
  type QueryNormalization,
} from "./query-color-normalization";

/** Raw artifact shape emitted by build-embedding-index.ts. */
export interface EmbeddingIndexArtifact {
  version: number;
  kind: string;
  model: string;
  dtype: string;
  encoder?: string;
  dimension: number;
  tcg?: string;
  scale: number;
  total: number;
  printingTotal?: number;
  entries: Array<{
    collectorNumber?: string | null;
    externalId: string;
    name: string;
    setCode: string | null;
    setName?: string | null;
    rarity?: string | null;
    imageUrl?: string | null;
    recognitionFamilyId?: string | null;
    exactPrintingId?: string | null;
    releaseDate?: string | null;
    printings?: CardScanPrinting[];
  }>;
  vectors: string; // base64 Int8Array
  thresholds?: Partial<EmbeddingMatchThresholds>;
  modelUrl?: string;
  gateUrl?: string;
  /** Declared per-game policy, when the publisher embeds it. */
  acceptancePolicy?: { queryNormalization?: string };
}

function inferEncoder(model: string): EncoderKind {
  return /dinov2/i.test(model) ? "dinov2" : "clip";
}

// ---------- index parsing ----------

function base64ToInt8Array(base64: string): Int8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int8Array(bytes.buffer);
}

export function parseEmbeddingIndex(
  artifact: EmbeddingIndexArtifact,
  tcg: TcgCode = "pokemon",
  packed?: Int8Array,
): EmbeddingIndex {
  const dimension = artifact.dimension;
  const vectors = packed ?? base64ToInt8Array(artifact.vectors);
  const total = artifact.entries.length;

  // Precompute inverse L2 norm per entry (over the int8 rows). The int8 scale
  // cancels in cosine, so we can work on the raw bytes directly.
  const invNorms = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const base = i * dimension;
    let sq = 0;
    for (let k = 0; k < dimension; k++) {
      const x = vectors[base + k]!;
      sq += x * x;
    }
    invNorms[i] = sq > 0 ? 1 / Math.sqrt(sq) : 0;
  }

  const entries: EmbeddingIndexEntry[] = artifact.entries.map((e) => ({
    externalId: e.externalId,
    collectorNumber: e.collectorNumber,
    name: e.name,
    setCode: e.setCode ?? null,
    setName: e.setName ?? null,
    rarity: e.rarity ?? null,
    imageUrl: e.imageUrl ?? null,
    recognitionFamilyId: e.recognitionFamilyId ?? null,
    exactPrintingId: e.exactPrintingId ?? e.externalId,
    releaseDate: e.releaseDate ?? null,
    printings: e.printings?.map((printing) => ({
      ...printing,
      externalId: printing.externalId || printing.exactPrintingId,
    })),
  }));

  const encoder =
    (artifact.encoder as EncoderKind) ?? inferEncoder(artifact.model);
  return {
    model: artifact.model,
    dtype: artifact.dtype,
    encoder,
    // A declared value this build knows wins; an unknown or missing one falls
    // back to the built-in profile for the game, as the native clients do.
    queryNormalization:
      (encoder === "arcface"
        ? parseQueryNormalization(artifact.acceptancePolicy?.queryNormalization)
        : null) ?? builtinQueryNormalization(tcg, encoder),
    dimension,
    tcg,
    scale: artifact.scale,
    total,
    printingTotal: artifact.printingTotal,
    entries,
    vectors,
    invNorms,
    thresholds: {
      ...DEFAULT_EMBEDDING_MATCH_THRESHOLDS,
      ...artifact.thresholds,
    },
    modelUrl: artifact.modelUrl ? scanIndexAssetUrl(artifact.modelUrl) : null,
    gateUrl: artifact.gateUrl ? scanIndexAssetUrl(artifact.gateUrl) : null,
  };
}

// ---------- card-face rejection gate ----------

/**
 * Open-set rejection gate: a logistic head trained on the same L2-normalised
 * embedding this module already computes (train-rejection-gate.ts). Crops that
 * score below the threshold are packs / card backs / hands / bad crops and
 * must not be matched against the index — the nearest card is meaningless for
 * them. Runtime cost: one dot product.
 */
export interface CardFaceGate {
  weights: Float32Array;
  bias: number;
  threshold: number;
  model: string;
  dimension: number;
}

const gatePromises = new Map<string, Promise<CardFaceGate | null>>();

/**
 * Lazily fetch the rejection-gate artifact. Resolves null (gate disabled) when
 * the artifact is missing or does not match the index's encoder — a stale gate
 * from a different embedding model would reject arbitrarily.
 */
export function ensureCardFaceGate(
  index: Pick<EmbeddingIndex, "model" | "dimension" | "gateUrl">,
): Promise<CardFaceGate | null> {
  const gateUrl = index.gateUrl ?? scanIndexAssetUrl("card-face-gate.json");
  let gatePromise = gatePromises.get(gateUrl);
  if (!gatePromise) {
    gatePromise = (async () => {
      try {
        const res = await fetch(gateUrl);
        if (!res.ok) return null;
        const artifact = (await res.json()) as {
          model?: string;
          dimension?: number;
          weights?: number[];
          bias?: number;
          recommendedThreshold?: number;
        };
        if (
          !Array.isArray(artifact.weights) ||
          typeof artifact.bias !== "number"
        ) {
          return null;
        }
        return {
          weights: Float32Array.from(artifact.weights),
          bias: artifact.bias,
          threshold: artifact.recommendedThreshold ?? 0.5,
          model: artifact.model ?? "",
          dimension: artifact.dimension ?? artifact.weights.length,
        };
      } catch {
        return null;
      }
    })();
    gatePromises.set(gateUrl, gatePromise);
  }

  return gatePromise.then((gate) => {
    if (!gate) return null;
    if (gate.dimension !== index.dimension) return null;
    if (gate.model && gate.model !== index.model) return null;
    return gate;
  });
}

/** Card-face probability for an L2-normalised embedding (sigmoid of w·e+b). */
export function scoreCardFaceGate(
  gate: CardFaceGate,
  embedding: Float32Array,
): number {
  let z = gate.bias;
  for (let k = 0; k < gate.weights.length; k++)
    z += gate.weights[k]! * embedding[k]!;
  return 1 / (1 + Math.exp(-z));
}

// ---------- encoder (lazy-loaded Transformers.js) ----------

type TransformersModule = {
  AutoProcessor: { from_pretrained: (id: string) => Promise<unknown> };
  AutoImageProcessor: { from_pretrained: (id: string) => Promise<unknown> };
  AutoModel: {
    from_pretrained: (
      id: string,
      opts: { dtype: string; device?: string },
    ) => Promise<unknown>;
  };
  CLIPVisionModelWithProjection: {
    from_pretrained: (
      id: string,
      opts: { dtype: string; device?: string },
    ) => Promise<unknown>;
  };
  RawImage: new (
    data: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    channels: number,
  ) => unknown;
  env: {
    allowLocalModels: boolean;
    allowRemoteModels: boolean;
  };
};

let modelPromise: Promise<void> | null = null;
let loadingModelKey: string | null = null;
let activeModelKey: string | null = null;
/** Encoder closure: card crop canvas → raw (un-normalised) embedding vector. */
type EmbedFunction = (cardCanvas: HTMLCanvasElement) => Promise<Float32Array>;
export async function createArcFaceEncoder(
  ort: typeof import("onnxruntime-web"),
  source: string | Uint8Array,
) {
  const options = { executionProviders: ["wasm"] };
  const session =
    typeof source === "string"
      ? await ort.InferenceSession.create(source, options)
      : await ort.InferenceSession.create(source, options);
  const embed: EmbedFunction = async (cardCanvas) => {
    const input = new ort.Tensor("float32", arcfacePreprocess(cardCanvas), [
      1,
      3,
      ARCFACE_IMG_SIZE,
      ARCFACE_IMG_SIZE,
    ]);
    const out = await session.run({ pixel_values: input });
    return new Float32Array(out.embedding!.data as Float32Array);
  };
  return { embed, release: () => session.release() };
}

let embedFn: EmbedFunction | null = null;
const cachedEmbedFunctions = new Map<string, EmbedFunction>();

export interface EmbeddingModelConfig {
  /** HF model id; must match the index's `model`. */
  model?: string;
  /** Quantization dtype; must match the index's `dtype`. */
  dtype?: string;
  /** Encoder family; must match the index's `encoder`. */
  encoder?: EncoderKind;
  /** ONNX file URL for self-hosted encoders (arcface); from the index artifact. */
  modelUrl?: string | null;
  /** "webgpu" | "wasm"; undefined lets Transformers.js pick (WASM default). */
  device?: string;
  onStatus?: (message: string) => void;
}

/** Training-contract input size for the arcface encoder. */
const ARCFACE_IMG_SIZE = 224;
const ARCFACE_COVER_SIZE = 256;

/**
 * The arcface training/index preprocessing contract (mirrors the trainer's
 * contract_resize and CardEmbeddingEncoder.swift): scale so the shortest edge
 * reaches 256 (and both edges cover 224), ceil dimensions, center-crop 224.
 * Returns CHW float32 in [0,1]; ImageNet mean/std are baked into the ONNX
 * graph, matching the iOS Core ML export. Browser canvas resampling is not
 * PIL-bicubic — the same accepted drift the DINOv2 path already has between
 * sharp (index build) and canvas (query).
 */
function arcfacePreprocess(cardCanvas: HTMLCanvasElement): Float32Array {
  const w = cardCanvas.width;
  const h = cardCanvas.height;
  const s = Math.max(
    ARCFACE_COVER_SIZE / Math.min(w, h),
    ARCFACE_IMG_SIZE / w,
    ARCFACE_IMG_SIZE / h,
  );
  const rw = Math.ceil(w * s);
  const rh = Math.ceil(h * s);
  const left = Math.floor((rw - ARCFACE_IMG_SIZE) / 2);
  const top = Math.floor((rh - ARCFACE_IMG_SIZE) / 2);

  const crop = document.createElement("canvas");
  crop.width = ARCFACE_IMG_SIZE;
  crop.height = ARCFACE_IMG_SIZE;
  const ctx = getContext2d(crop);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Draw the resized image shifted so the 224x224 center crop lands on canvas.
  ctx.drawImage(cardCanvas, 0, 0, w, h, -left, -top, rw, rh);

  const { data } = ctx.getImageData(0, 0, ARCFACE_IMG_SIZE, ARCFACE_IMG_SIZE);
  const plane = ARCFACE_IMG_SIZE * ARCFACE_IMG_SIZE;
  const chw = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    chw[i] = data[i * 4]! / 255;
    chw[plane + i] = data[i * 4 + 1]! / 255;
    chw[2 * plane + i] = data[i * 4 + 2]! / 255;
  }
  return chw;
}

export function isEmbeddingModelReady(): boolean {
  return embedFn !== null;
}

/** Idempotently load the embedding model + processor. Safe to call repeatedly. */
export async function ensureEmbeddingModel(
  config: EmbeddingModelConfig = {},
): Promise<void> {
  const model = config.model ?? "Xenova/clip-vit-base-patch32";
  const dtype = config.dtype ?? "q8";
  const encoder = config.encoder ?? inferEncoder(model);
  const device = config.device ? { device: config.device } : {};
  const desiredModelKey = JSON.stringify({
    model,
    dtype,
    encoder,
    modelUrl: config.modelUrl ?? null,
    device: config.device ?? null,
  });

  if (isEmbeddingModelReady() && activeModelKey === desiredModelKey) return;
  const cached = cachedEmbedFunctions.get(desiredModelKey);
  if (cached) {
    embedFn = cached;
    activeModelKey = desiredModelKey;
    return;
  }
  if (modelPromise) {
    if (loadingModelKey === desiredModelKey) return modelPromise;
    await modelPromise;
    return ensureEmbeddingModel(config);
  }

  if (encoder === "arcface" && !config.modelUrl) {
    throw new Error(
      "arcface index artifact is missing modelUrl (rebuild with build-arcface-web-index)",
    );
  }

  // Do not allow a newly downloaded index to run against a session retained
  // from the previous manifest. The scanner awaits this load before inference.
  embedFn = null;
  activeModelKey = null;
  loadingModelKey = desiredModelKey;

  if (encoder === "arcface") {
    const modelUrl = config.modelUrl!;
    modelPromise = (async () => {
      config.onStatus?.("Loading scanner model…");
      const ort = await import("onnxruntime-web");
      // ORT-Web resolves its WASM runtime relative to the bundle, which Next's
      // chunking breaks; pin to the CDN of the installed version (the scanner
      // already allows remote model delivery — HF CDN for dinov2/clip).
      ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web ?? ort.env.versions.common}/dist/`;
      embedFn = (await createArcFaceEncoder(ort, modelUrl)).embed;
      config.onStatus?.("Scanner model ready");
    })();

    try {
      await modelPromise;
      activeModelKey = desiredModelKey;
      if (embedFn) cachedEmbedFunctions.set(desiredModelKey, embedFn);
    } finally {
      modelPromise = null;
      loadingModelKey = null;
    }
    return;
  }

  modelPromise = (async () => {
    config.onStatus?.("Loading scanner model…");
    const transformers =
      (await import("@huggingface/transformers")) as unknown as TransformersModule;

    // Allow remote (HF CDN) model download by default; self-hosting under
    // /models is handled by the static-delivery task.
    transformers.env.allowRemoteModels = true;
    const RawImageCtor = transformers.RawImage;
    const rawImageFromCanvas = (cardCanvas: HTMLCanvasElement) => {
      const ctx = getContext2d(cardCanvas);
      const imageData = ctx.getImageData(
        0,
        0,
        cardCanvas.width,
        cardCanvas.height,
      );
      return new RawImageCtor(
        imageData.data,
        cardCanvas.width,
        cardCanvas.height,
        4,
      );
    };

    if (encoder === "dinov2") {
      const proc = (await transformers.AutoImageProcessor.from_pretrained(
        model,
      )) as (image: unknown) => Promise<Record<string, unknown>>;
      const net = (await transformers.AutoModel.from_pretrained(model, {
        dtype,
        ...device,
      })) as (inputs: Record<string, unknown>) => Promise<{
        last_hidden_state: { data: Float32Array; dims: number[] };
      }>;
      embedFn = async (cardCanvas: HTMLCanvasElement) => {
        const inputs = await proc(rawImageFromCanvas(cardCanvas));
        const out = await net(inputs);
        // DINOv2 has no projection head: use the CLS token (position 0).
        const lhs = out.last_hidden_state;
        const hidden = lhs.dims[lhs.dims.length - 1]!;
        return new Float32Array(lhs.data.slice(0, hidden));
      };
    } else {
      const proc = (await transformers.AutoProcessor.from_pretrained(
        model,
      )) as (image: unknown) => Promise<Record<string, unknown>>;
      const net =
        (await transformers.CLIPVisionModelWithProjection.from_pretrained(
          model,
          { dtype, ...device },
        )) as (
          inputs: Record<string, unknown>,
        ) => Promise<{ image_embeds: { data: Float32Array } }>;
      embedFn = async (cardCanvas: HTMLCanvasElement) => {
        const inputs = await proc(rawImageFromCanvas(cardCanvas));
        const { image_embeds } = await net(inputs);
        return new Float32Array(image_embeds.data);
      };
    }
    config.onStatus?.("Scanner model ready");
  })();

  try {
    await modelPromise;
    activeModelKey = desiredModelKey;
    if (embedFn) cachedEmbedFunctions.set(desiredModelKey, embedFn);
  } finally {
    modelPromise = null;
    loadingModelKey = null;
  }
}

/**
 * Embed a rectified card crop into an L2-normalised vector.
 * Returns null if the model is not loaded.
 */
export async function computeEmbeddingFromCanvas(
  cardCanvas: HTMLCanvasElement,
  queryNormalization: QueryNormalization = "none",
  embed: EmbedFunction | null = embedFn,
): Promise<Float32Array | null> {
  if (!embed) return null;

  // One encoder pass per query rendering (raw, colour-normalized, or both
  // for the blend). Normalization precedes the resize contract so its
  // statistics come from the whole crop, as on iOS and Android.
  const outputs: Float32Array[] = [];
  for (const normalize of queryRenderings(queryNormalization)) {
    const source = normalize ? colorNormalizedCanvas(cardCanvas) : cardCanvas;
    const out = await embed(source); // raw embedding (copied out of tensor)

    // L2 normalise (query side; entry side handled via precomputed invNorms).
    let sq = 0;
    for (let i = 0; i < out.length; i++) sq += out[i]! * out[i]!;
    const norm = Math.sqrt(sq);
    if (norm > 1e-8) for (let i = 0; i < out.length; i++) out[i]! /= norm;
    outputs.push(out);
  }
  return outputs.length === 1 ? outputs[0]! : blendEmbeddings(outputs);
}

/** A copy of the crop with grey-world white balance and 1 % autocontrast applied. */
function colorNormalizedCanvas(
  cardCanvas: HTMLCanvasElement,
): HTMLCanvasElement {
  const { width, height } = cardCanvas;
  if (width <= 0 || height <= 0) return cardCanvas;
  const normalized = document.createElement("canvas");
  normalized.width = width;
  normalized.height = height;
  const context = getContext2d(normalized);
  context.drawImage(cardCanvas, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  normalizeRgba(image.data);
  context.putImageData(image, 0, 0);
  return normalized;
}

/**
 * Embed one crop with every distinct per-game model and merge their calibrated
 * shard results. Model sessions are cached, so automatic mode downloads and
 * initializes each model once, then only switches the active inference closure.
 */
export async function computeEmbeddingMatchesFromCanvas(
  cardCanvas: HTMLCanvasElement,
  indexes: readonly EmbeddingIndex[],
  options: EmbeddingMatchOptions = {},
): Promise<BrowserVideoScanCandidate[]> {
  const groups = new Map<string, EmbeddingIndex[]>();
  for (const index of indexes) {
    const key = embeddingModelKey(index);
    const group = groups.get(key) ?? [];
    group.push(index);
    groups.set(key, group);
  }
  const topK = options.topK ?? 20;
  const candidates: BrowserVideoScanCandidate[] = [];
  for (const group of groups.values()) {
    const primary = group[0]!;
    await ensureEmbeddingModel({
      model: primary.model,
      dtype: primary.dtype,
      encoder: primary.encoder,
      modelUrl: primary.modelUrl,
    });
    const embedding = await computeEmbeddingFromCanvas(
      cardCanvas,
      primary.queryNormalization,
    );
    if (!embedding) continue;
    const { matchEmbeddingShardsInWorker } =
      await import("./embedding-search-client");
    candidates.push(
      ...(await matchEmbeddingShardsInWorker(embedding, group, options)),
    );
  }
  return candidates
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, topK);
}
