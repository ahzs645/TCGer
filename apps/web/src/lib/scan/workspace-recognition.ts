import {
  localReviewFloor,
  distinctPrintingNumbers,
} from "@tcg/client-runtime/scanner";
import type { ScanChoice } from "@tcg/client-runtime/operations";
import { normalizeCardTitle } from "./collector-ocr";
import { unpackGallery } from "./packed-gallery.mjs";
import policies from "../../../../../tools/scanner-acceptance-policies.json";
import exclusions from "../../../../../tools/scanner-gallery-exclusions.json";
import type {
  EmbeddingIndex,
  EmbeddingIndexArtifact,
} from "./embedding-matcher";
import type { BrowserVideoScanCandidate } from "./scan-types";
import {
  contentAddressCheck,
  validateEmbeddingArtifact,
} from "./scanner-asset-diagnostics";

export type Game = keyof typeof policies.games;
export const games = Object.keys(policies.games) as Game[];

export function scannerGame(value: string): Game {
  const game = games.find((game) => game === value);
  if (!game) throw new Error("No on-device scanner for this game.");
  return game;
}

export interface Descriptor {
  tcg: Game;
  version: number;
  model: string;
  file: string;
  compact?: { file: string; bytes: number };
  total: number;
  bytes: number;
  dimension: number;
  encoder: string;
}

export function checkDescriptor(game: Game, entry: Descriptor) {
  if (
    entry?.tcg !== game ||
    entry.encoder !== "arcface" ||
    entry.dimension !== 384 ||
    !Number.isSafeInteger(entry.version) ||
    !Number.isSafeInteger(entry.total) ||
    entry.total < 1 ||
    !Number.isSafeInteger(entry.bytes) ||
    entry.bytes < 1 ||
    !entry.model ||
    !/^objects\/[a-f0-9]{64}\.(json|bin)$/.test(entry.file)
  ) {
    throw new Error("No compatible ArcFace download for " + game + ".");
  }
}

export async function verifyModel(bytes: ArrayBuffer, file: string) {
  if (
    !/^objects\/[a-f0-9]{64}\.onnx$/.test(file) ||
    (await contentAddressCheck(new Uint8Array(bytes), file))
  ) {
    throw new Error("Scanner model failed SHA-256 verification.");
  }
}

export async function readIndex(bytes: ArrayBuffer, entry: Descriptor) {
  if (
    bytes.byteLength !== entry.bytes ||
    (await contentAddressCheck(new Uint8Array(bytes), entry.file))
  ) {
    throw new Error("Scanner index failed size or SHA-256 verification.");
  }
  const { raw, packed }: { raw: EmbeddingIndexArtifact; packed?: Int8Array } =
    entry.file.endsWith(".bin")
      ? unpackGallery(bytes)
      : { raw: JSON.parse(new TextDecoder().decode(bytes)) };
  const errors = validateEmbeddingArtifact(raw, entry, packed);
  const validId = (value: unknown) =>
    typeof value === "string" && !!value.trim();
  if (
    errors.length ||
    raw.version !== entry.version ||
    raw.model !== entry.model ||
    raw.encoder !== entry.encoder ||
    raw.scale !== 127 ||
    raw.gateUrl ||
    !raw.modelUrl ||
    !/^objects\/[a-f0-9]{64}\.onnx$/.test(raw.modelUrl) ||
    Object.values(raw.thresholds ?? {}).some(
      (v) => !Number.isFinite(v) || v < 0 || v > 1,
    ) ||
    raw.entries.some(
      (row) =>
        !validId(row.externalId) ||
        !validId(row.name) ||
        (row.printings != null &&
          (!Array.isArray(row.printings) ||
            row.printings.some(
              (p) => !validId(p.externalId || p.exactPrintingId),
            ))),
    )
  ) {
    throw new Error("Incompatible scanner index. " + errors.join(" "));
  }
  return { raw, packed, modelFile: raw.modelUrl };
}

// Keep row offsets aligned with the packed vectors. A zero inverse norm
// removes non-targets from both the worker and synchronous cosine searches.
export function applyGalleryPolicy(index: EmbeddingIndex, game: Game) {
  const patterns = exclusions.games[game].namePatterns.map(
    (pattern) => new RegExp(pattern, "i"),
  );
  if (patterns.length)
    index.entries.forEach(({ name }, i) => {
      if (patterns.some((pattern) => pattern.test(name))) index.invNorms[i] = 0;
    });
}

export function workspaceChoice(
  game: Game,
  index: Pick<EmbeddingIndex, "thresholds" | "model" | "queryNormalization">,
  matches: BrowserVideoScanCandidate[],
  binder = false,
  unfiltered = matches,
  quality?: { sharp: boolean; focusVariance: number },
): ScanChoice {
  const policy = policies.games[game];
  const minimum = Math.max(
    index.thresholds.minSimilarity,
    policy.strongAcceptanceScore,
    localReviewFloor(game),
  );
  const margin = Math.max(index.thresholds.minMargin, policy.ambiguityMargin);
  const best = matches[0];
  const score = best?.confidence ?? 0;
  const names = new Set(
    unfiltered
      .slice(0, policy.hubTopK)
      .filter((m) => m.confidence >= policy.hubSimilarity)
      .map((m) => m.name.trim().toLowerCase()),
  );
  // Match the native scanners' case, punctuation and diacritic folding.
  // A straight vs typographic apostrophe can otherwise hide both printings.
  const titles = new Set(
    [...names].map((name) => normalizeCardTitle(name) || name),
  );
  const hub =
    policy.hubDistinctNames > 0 && titles.size >= policy.hubDistinctNames;
  const spellingVariants = titles.size < names.size;
  const diagnostics = {
    model: index.model,
    normalization: index.queryNormalization,
    score,
    minimum,
    margin,
    hub,
    spellingVariants,
    quality,
  };
  if (hub || !best || !Number.isFinite(score) || score < policy.evidenceFloor) {
    return {
      cards: [],
      confidence: 0,
      clearFrame: true,
      reviewRequired: true,
      diagnostics,
    };
  }

  // A family match is evidence for the artwork. Only a single scoped
  // printing can be committed automatically, even with a perfect cosine.
  const cards: ScanChoice["cards"] = [];
  const seen = new Set<string>();
  for (const match of matches) {
    if (
      match.confidence < policy.evidenceFloor ||
      score - match.confidence > margin
    )
      continue;
    for (const card of familyCards(game, match)) {
      if (!seen.has(card.id)) cards.push(card);
      seen.add(card.id);
    }
  }
  const reviewRequired =
    spellingVariants ||
    quality?.sharp === false ||
    score < minimum ||
    cards.length !== 1 ||
    (binder && policy.titleGate === "binderPage");
  return {
    cards,
    confidence: score,
    reviewRequired,
    clearFrame: false,
    diagnostics,
  };
}

// Reuse the 96 x 96 focus preview for the 10 x 10 interior grid.
export function backSample(gray: Float32Array) {
  if (gray.length !== 96 * 96) return [];
  const sample = new Array<number>(100).fill(0);
  for (let y = 8; y < 88; y++) {
    const offset = ((y >> 3) - 1) * 10;
    for (let x = 8; x < 88; x++)
      sample[offset + (x >> 3) - 1] += gray[y * 96 + x] / 64;
  }
  return sample;
}

// Ignore isolated hot pixels and JPEG noise on a nearly uniform frame.
export function hasCardContrast(gray: Float32Array) {
  if (!gray.length) return false;
  const hist = new Uint32Array(256);
  for (const v of gray) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  let low = 0,
    high = 255;
  let left = Math.floor(gray.length * 0.01),
    right = left;
  while (low < 255 && hist[low] <= left) left -= hist[low++];
  while (high > 0 && hist[high] <= right) right -= hist[high--];
  return high - low >= 12;
}

type ViewResult = { matches: BrowserVideoScanCandidate[]; choice: ScanChoice };

// Small framing errors move the encoder's center window. Recheck uncertain
// views without changing the full-resolution source used for footer OCR.
// Multiple views of one frame must never become temporal stability votes.
export async function chooseCrop(
  game: Game,
  evaluate: (fraction: number) => Promise<ViewResult>,
): Promise<ViewResult> {
  const first = await evaluate(1);
  if (
    game === "yugioh" ||
    !first.matches.length ||
    first.choice.confidence >= 0.85 ||
    (first.choice.diagnostics as { hub?: boolean })?.hub
  )
    return first;
  const views = [first, await evaluate(0.9), await evaluate(0.8)];
  const best = views.reduce((a, b) =>
    b.choice.confidence > a.choice.confidence ? b : a,
  );
  const id = best.choice.cards[0]?.id;
  if (!id) return first;
  const agree = views.filter(
    (v) =>
      v.choice.cards[0]?.id === id &&
      v.choice.confidence >= policies.games[game].evidenceFloor,
  );
  const conflict = views.some(
    (v) =>
      v.choice.cards[0]?.id !== id &&
      v.choice.cards.length &&
      best.choice.confidence - v.choice.confidence <
        policies.games[game].ambiguityMargin,
  );
  const choice = best.choice;
  return {
    matches: best.matches,
    choice: {
      ...choice,
      reviewRequired: !!choice.reviewRequired || agree.length < 2 || conflict,
      diagnostics: {
        ...(choice.diagnostics as object),
        cropScale: [1, 0.9, 0.8][views.indexOf(best)],
        agreeingViews: agree.length,
        conflict,
      },
    },
  };
}

function familyCards(game: Game, match: BrowserVideoScanCandidate) {
  const cards: ScanChoice["cards"] = [];
  const prints = match.printings?.length ? match.printings : [match];
  for (const printing of prints) {
    const id = printing.externalId || printing.exactPrintingId;
    if (!id) continue;
    cards.push({
      id,
      tcg: game,
      name: match.name,
      setCode: printing.setCode ?? undefined,
      setName: printing.setName ?? undefined,
      collectorNumber: printing.collectorNumber ?? undefined,
      rarity: printing.rarity ?? undefined,
      releasedAt: printing.releaseDate ?? undefined,
    });
  }

  return cards;
}

// Expand the review list separately from the automatic decision. Several
// sets may reuse both the artwork and collector number. Surface distinct
// printed numbers first while preserving every original alternative.
export async function refineMagicReview(
  initial: ViewResult,
  rawView: () => Promise<ViewResult>,
  readTitle?: () => Promise<string>,
): Promise<ScanChoice> {
  const original = initial.choice;
  if (
    !original.reviewRequired ||
    (original.diagnostics as { hub?: boolean })?.hub
  )
    return original;
  const policy = policies.games.magic;
  const title = (m: BrowserVideoScanCandidate) => normalizeCardTitle(m.name);
  const first = initial.matches[0];
  if (!first) return original;
  // A confident family needs another pass only if there is another
  // artwork with that name among its nearest neighbors.
  if (
    original.confidence >= 0.85 &&
    !initial.matches.slice(1).some((m) => title(m) === title(first))
  )
    return original;
  const raw = await rawView();
  if (!raw.choice.cards.length || !raw.matches.length) return original;
  const best = raw.matches[0];
  const strong = best.confidence >= policy.strongAcceptanceScore;
  const candidates = [...initial.matches, ...raw.matches].filter(
    (m) =>
      Number.isFinite(m.confidence) && m.confidence >= policy.evidenceFloor,
  );
  let leader = first;
  let refinement = "same-title";
  if (
    strong &&
    best.confidence > original.confidence + policy.ambiguityMargin &&
    best.confidence - (raw.matches[1]?.confidence ?? 0) > policy.ambiguityMargin
  ) {
    leader = best;
    refinement = "original-color";
  } else if (
    readTitle &&
    !strong &&
    original.confidence < policy.strongAcceptanceScore &&
    Math.max(best.confidence, original.confidence) >= 0.65 &&
    new Set(candidates.map(title)).size > 1
  ) {
    // Only a complete, unambiguous line from the printed title band may
    // reorder visual neighbors. Never use fuzzy text to choose a printing.
    const observed = new Set(
      (await readTitle())
        .split(/\r?\n/)
        .map(normalizeCardTitle)
        .filter((t) => t.length >= 4),
    );
    const exact = candidates.filter((m) => observed.has(title(m)));
    if (new Set(exact.map(title)).size === 1) {
      leader = exact.reduce((a, b) => (a.confidence >= b.confidence ? a : b));
      refinement = "printed-title";
    }
  }
  if (
    refinement === "same-title" &&
    (!original.cards.length || title(first) !== title(best))
  )
    return original;
  if (!title(leader)) return original;
  const byId = new Map<string, ScanChoice["cards"][number]>();
  for (const match of [leader, ...candidates]) {
    if (title(match) !== title(leader)) continue;
    for (const card of familyCards("magic", match)) byId.set(card.id, card);
  }
  if (
    refinement === "same-title" &&
    ![...byId.keys()].some((id) => !original.cards.some((c) => c.id === id))
  )
    return original;
  for (const card of original.cards)
    if (!byId.has(card.id)) byId.set(card.id, card);
  if (!byId.size) return original;
  return {
    ...original,
    cards: distinctPrintingNumbers([...byId.values()]),
    reviewRequired: true,
    clearFrame: false,
    confidence: leader.confidence,
    diagnostics: {
      ...(original.diagnostics as object),
      refinement,
      reviewScore: leader.confidence,
    },
  };
}
