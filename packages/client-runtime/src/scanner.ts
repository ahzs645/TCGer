import {
  cardGeometryQuadSchema,
  upsertBinderPageSchema,
  type Card,
  type CardGeometryResponse,
  type BinderPagePlacement,
} from "@tcg/api-types";
import {
  printingChoices,
  type Quad,
  type ScanChoice,
  type Photo,
} from "./operations";
import type { Client } from "./library";

export const bounds: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function safeQuad(quad: Quad): Quad {
  const parsed = cardGeometryQuadSchema.safeParse(
    quad.map((p) => ({ x: clamp(p.x), y: clamp(p.y) })),
  );
  if (!parsed.success)
    throw new Error("Keep the four corners clockwise and separated.");
  return parsed.data;
}
export function grid(rows = 3, columns = 3) {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows * columns > 100
  )
    throw new Error("Invalid page size");
  return Array.from(
    { length: rows * columns },
    (_, i) =>
      bounds.map((p) => ({
        x: ((i % columns) + p.x) / columns,
        y: (Math.floor(i / columns) + p.y) / rows,
      })) as Quad,
  );
}
// A regular pocket grid mapped through the four outside corners of the
// page. Project every junction from the same square to keep seams shared.
export function pageGrid(size: number, corners: Quad): Quad[] {
  const [a, b, c, d] = safeQuad(corners);
  const dx1 = b.x - c.x,
    dx2 = d.x - c.x,
    dy1 = b.y - c.y,
    dy2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-8) throw new Error("Spread the page corners apart.");
  const g = (sx * dy2 - dx2 * sy) / det,
    h = (dx1 * sy - sx * dy1) / det;
  return grid(size, size).map((cell) =>
    safeQuad(
      cell.map(({ x, y }) => {
        const w = 1 + g * x + h * y;
        return {
          x: (a.x * (1 - x - y) + (1 + g) * x * b.x + (1 + h) * y * d.x) / w,
          y: (a.y * (1 - x - y) + (1 + g) * x * b.y + (1 + h) * y * d.y) / w,
        };
      }) as Quad,
    ),
  );
}

export function outlines(
  photo: Pick<Photo, "width" | "height">,
  geometry: CardGeometryResponse,
) {
  if (
    geometry.image.width !== photo.width ||
    geometry.image.height !== photo.height
  )
    throw new Error("Outlines do not match this image.");
  if (!geometry.detections.length)
    throw new Error("No card outlines found. Adjust the corners manually.");
  return geometry.detections.map((d) => safeQuad(d.quad));
}
export type Consensus = {
  key: string;
  frames: number;
  held?: string;
  clearFrames?: number;
};
export function observe(last: Consensus | undefined, choice: ScanChoice) {
  const card = choice.cards[0];
  const key =
    card && choice.confidence > 0 && !choice.reviewRequired
      ? JSON.stringify([card.tcg, card.id])
      : "";
  if (last?.held) {
    // Require two clear frames. Flicker and alternate printings are not removals.
    const clear = choice.clearFrame ?? !choice.cards.length;
    const clearFrames = clear ? (last.clearFrames ?? 0) + 1 : 0;
    return {
      key: "",
      frames: 0,
      clearFrames,
      accept: false,
      held: clearFrames >= 2 ? undefined : last.held,
    };
  }
  const frames = key ? (key === last?.key ? last.frames + 1 : 1) : 0;
  const accept = !!key && frames === 3;
  return {
    key,
    frames,
    accept,
    held: accept ? key : undefined,
  };
}
export type Engine = "local" | "embedding" | "phash";
export interface Settings {
  game: string;
  engine: Engine;
  language: string;
  setCode: string;
  interval: number;
  autoOpen: boolean;
}
export type ScanRequest = Settings & {
  model?: "dinov2";
  record?: boolean;
  attempts?: boolean;
  upload?: boolean;
  binder?: boolean;
  automatic?: boolean;
  corrected?: boolean;
  onRateLimit?: (seconds: number) => void;
};
// Additional workspace review gate. The released Yu-Gi-Oh! encoder
// cleared 0.65 on other games under glare, even across agreeing crops.
// Keep low-scoring candidates visible for manual confirmation.
export const localReviewFloor = (game: string) =>
  game === "yugioh" ? 0.75 : 0;

// Preserve the visual winner and every exact printing. For its title, put
// distinct printed numbers ahead of reissues of an already visible number.
export function distinctPrintingNumbers(cards: Card[]) {
  if (cards[0]?.tcg !== "magic") return cards;
  const seen = new Set<string>(),
    first: Card[] = [],
    repeats: Card[] = [];
  for (const card of cards) {
    const number = card.collectorNumber?.trim().toUpperCase();
    if (!number || card.name !== cards[0].name || card.tcg !== cards[0].tcg)
      first.push(card);
    else if (seen.has(number)) repeats.push(card);
    else {
      seen.add(number);
      first.push(card);
    }
  }
  return repeats.length ? [...first, ...repeats] : cards;
}

export function reviewLocalChoice(
  game: string,
  choice: ScanChoice,
): ScanChoice {
  if (choice.cards.length && choice.confidence < localReviewFloor(game))
    return { ...choice, reviewRequired: true };
  if (game === "magic" && choice.reviewRequired)
    return { ...choice, cards: distinctPrintingNumbers(choice.cards) };
  return choice;
}

export async function identify(
  client: Client,
  photo: Photo,
  options: ScanRequest,
  signal?: AbortSignal,
): Promise<ScanChoice> {
  const { onRateLimit, ...request } = options;
  if (options.engine === "local") {
    if (!client.scanner || (request.model === "dinov2" && !client.apple))
      throw new Error("This installation has no on-device model.");
    return reviewLocalChoice(
      options.game,
      await client.scanner.recognize(
        { ...request, uri: photo.uri },
        signal,
        photo.file,
      ),
    );
  }
  if (!client.remote)
    throw new Error("Connect a server for image recognition.");
  const scanEngine = options.engine;
  const result = await client.remote.execute(
    (api, cancel) =>
      api.scan(
        photo.file,
        options.game,
        {
          scanEngine,
          setCodeHint: options.setCode || undefined,
          signal: cancel,
          onRateLimit: onRateLimit ?? (() => {}),
        },
        options.upload,
      ),
    signal,
  );
  const decision = result.meta?.catalogDecision;
  const cards = printingChoices(result);
  const hint = options.setCode.trim().toLowerCase();
  const approved =
    decision?.accepted !== false &&
    !!result.match &&
    !!cards.length &&
    (!hint || cards[0].setCode?.trim().toLowerCase() === hint);
  const confidence = result.match?.confidence ?? 0;
  return {
    cards,
    clearFrame:
      !result.match &&
      (decision?.reason === "low-confidence" ||
        decision?.reason === "no-catalog-match" ||
        !cards.length),
    confidence: approved
      ? clamp(confidence > 1 ? confidence / 100 : confidence)
      : 0,
    reviewRequired: !approved || !!result.match?.requiresPrintingChoice,
    diagnostics: {
      meta: result.meta,
      debug: result.debugCapture,
      warning: result.debugCaptureError,
    },
  };
}
export interface Entry {
  rowId: string;
  card: Card;
  language: string;
  confidence: number;
  selected: boolean;
}
export interface Pocket {
  index: number;
  rotation?: number;
  suggestedId?: string;
  quad: Quad;
  choice?: ScanChoice;
  selected?: Card;
  error?: string;
}
export function pageInput(
  pageNumber: number,
  expectedRevision: number,
  pockets: Pocket[],
) {
  return upsertBinderPageSchema.parse({
    pageNumber,
    expectedRevision,
    capturedAt: new Date().toISOString(),
    placements: pockets.flatMap(({ index, quad, choice, selected }) => {
      if (!selected) return [];
      const [topLeft, topRight, bottomRight, bottomLeft] = safeQuad(quad);
      return [
        {
          slotIndex: index,
          cardId: selected.id,
          tcg: selected.tcg,
          name: selected.name,
          setCode: selected.setCode,
          confidence: clamp(choice?.confidence ?? 0),
          status: "matched",
          quad: { topLeft, topRight, bottomRight, bottomLeft },
        },
      ];
    }),
  });
}
export function savedPocket(p: BinderPagePlacement): Pocket {
  const card = { id: p.cardId, tcg: p.tcg, setCode: p.setCode, name: p.name };
  return {
    index: p.slotIndex,
    quad: safeQuad([
      p.quad.topLeft,
      p.quad.topRight,
      p.quad.bottomRight,
      p.quad.bottomLeft,
    ]),
    selected: p.status === "matched" ? card : undefined,
    choice: { cards: [card], confidence: p.confidence, diagnostics: {} },
  };
}

export interface Frame {
  image: string;
  game: string;
  expected?: string;
  binder?: boolean;
  automatic?: boolean;
  setCode?: string;
  negative?: boolean;
  actual?: string;
  duration: number;
  quad?: Quad;
  diagnostics: unknown;
}
export interface Recording {
  id: string;
  createdAt: string;
  frames: Frame[];
}
export function readRecording(value: unknown, id: string): Recording {
  const input = value as Recording;
  if (
    !Array.isArray(input?.frames) ||
    !input.frames.length ||
    input.frames.length > 60 ||
    JSON.stringify(input.frames).length > 64000000
  )
    throw new Error("Expected a recording with 1–60 frames under 64 MB.");
  const frames = input.frames.map((f) => {
    if (
      !f ||
      typeof f.image !== "string" ||
      !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(f.image) ||
      typeof f.game !== "string" ||
      !/^[a-z0-9_-]{1,40}$/.test(f.game) ||
      (f.negative != null &&
        (typeof f.negative !== "boolean" || (f.negative && !!f.expected))) ||
      [f.binder, f.automatic].some(
        (flag) => flag !== undefined && typeof flag !== "boolean",
      ) ||
      (f.setCode !== undefined &&
        (typeof f.setCode !== "string" || f.setCode.length > 64)) ||
      !Number.isFinite(f.duration) ||
      f.duration < 0 ||
      [f.actual, f.expected].some((s) => s != null && typeof s !== "string")
    )
      throw new Error("Invalid recording frame.");
    return { ...f, quad: f.quad ? safeQuad(f.quad) : undefined };
  });
  return { id, createdAt: new Date().toISOString(), frames };
}

// Rotate the original for each attempt to avoid compounding JPEG loss.
// Alternate angles are review suggestions only, never extra capture votes.
export async function recoverOrientation(
  first: ScanChoice,
  at: (degrees: number) => Promise<ScanChoice>,
  signal: AbortSignal,
) {
  let best = first,
    rotation = 0;
  const debug = first.diagnostics as {
    reason?: string;
    debug?: { reason?: string };
  } | null;
  const reason = debug?.reason ?? debug?.debug?.reason;
  if (
    reason === "blank" ||
    reason === "card-back" ||
    !first.reviewRequired ||
    first.confidence >= 0.7
  )
    return { choice: first, rotation };
  for (const degrees of [90, 180, 270]) {
    if (signal.aborted) throw new Error("Scan cancelled.");
    const result = await at(degrees);
    if (result.cards.length && result.confidence > best.confidence) {
      best = result;
      rotation = degrees;
    }
  }
  if (signal.aborted) throw new Error("Scan cancelled.");
  if (
    !rotation ||
    best.reviewRequired ||
    best.confidence < 0.7 ||
    best.confidence - first.confidence < 0.05
  )
    return { choice: first, rotation: 0 };
  return { choice: { ...best, reviewRequired: true }, rotation };
}

// Only suggest a unique printing of the top artwork. A number from a
// different card, a conflicting set, or two possible IDs stays unresolved.
export function collectorSuggestion(
  cards: Card[],
  text: string,
): string | undefined {
  if (!cards.length || !text.trim()) return;
  const tokens: string[] =
    text
      .toUpperCase()
      .replace(/\s*\/\s*/g, "/")
      .match(/[A-Z0-9]+(?:-[A-Z0-9]+)*(?:\/\d+)?/g) ?? [];
  const norm = (v: string) => v.toUpperCase().replace(/^0+(?=\d)/, "");
  const sets = new Set(
    cards.map((c) => c.setCode?.toUpperCase()).filter(Boolean),
  );
  const seenSets = new Set(tokens.filter((t) => sets.has(t)));
  if (seenSets.size > 1) return;
  const numbers = new Set(
    tokens
      .filter(
        (t) => !seenSets.has(t) && /\d/.test(t) && !/^(19|20)\d{2}$/.test(t),
      )
      .map((t) => norm(t.split("/")[0])),
  );
  const matches = cards.filter((c) => {
    if (c.name !== cards[0].name || c.tcg !== cards[0].tcg) return false;
    const code = c.setCode?.toUpperCase();
    if (seenSets.size && (!code || !seenSets.has(code))) return false;
    if (c.tcg === "yugioh") return !!code && tokens.includes(code);
    const num =
      c.collectorNumber || (c.tcg === "pokemon" ? c.id.split("-")[1] : "");
    return !!num && numbers.has(norm(num));
  });
  return matches.length === 1 ? matches[0].id : undefined;
}

export interface ReplayResult {
  outcome: "correct" | "wrong" | "review" | "missed" | "rejected" | "unlabeled";
  duration: number;
  top1?: boolean;
  top5?: boolean;
  actual?: string;
}
export function scoreReplay(
  frame: Frame,
  choice: ScanChoice,
  duration: number,
): ReplayResult {
  const actual =
    choice.reviewRequired || choice.confidence <= 0
      ? undefined
      : choice.cards[0]?.id;
  const expected = frame.expected?.trim();
  const outcome = frame.negative
    ? actual
      ? "wrong"
      : "rejected"
    : !expected
      ? "unlabeled"
      : actual
        ? actual === expected
          ? "correct"
          : "wrong"
        : choice.cards.length
          ? "review"
          : "missed";
  const ids = choice.cards.map((card) => card.id);
  return {
    actual,
    duration,
    outcome,
    ...(expected && !frame.negative
      ? { top1: ids[0] === expected, top5: ids.slice(0, 5).includes(expected) }
      : {}),
  };
}
export function summarizeReplay(rows: ReplayResult[]) {
  const count = (outcome: ReplayResult["outcome"]) =>
    rows.filter((r) => r.outcome === outcome).length;
  const times = rows.map((r) => r.duration).sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(p * times.length) - 1] ?? 0;
  return {
    correct: count("correct"),
    wrong: count("wrong"),
    review: count("review"),
    missed: count("missed"),
    rejected: count("rejected"),
    unlabeled: count("unlabeled"),
    positive: rows.filter((r) => r.top1 !== undefined).length,
    top1: rows.filter((r) => r.top1).length,
    top5: rows.filter((r) => r.top5).length,
    p50: percentile(0.5),
    p95: percentile(0.95),
  };
}

// Only export measurements from this run. Imported session diagnostics,
// pictures, card IDs and the operator's labels must stay on the device.
export function replayReport(
  platform: string,
  engine: Engine | "dinov2",
  frames: Frame[],
  scores: ReplayResult[],
) {
  if (!frames.length || scores.length !== frames.length)
    throw new Error("Finish the replay before exporting results.");
  const grouped = new Map<string, ReplayResult[]>();
  const measurements = scores.map(
    ({ duration, outcome, top1, top5 }, index) => {
      const { game, binder, automatic, setCode } = frames[index];
      const group = grouped.get(game) ?? [];
      group.push(scores[index]);
      grouped.set(game, group);
      return {
        frame: index + 1,
        game,
        binder: !!binder,
        automatic: !!automatic,
        scoped: !!setCode?.trim(),
        durationMs: duration,
        outcome,
        top1,
        top5,
      };
    },
  );
  return {
    schema: "tcger-scanner-replay-v1",
    platform,
    engine,
    summary: summarizeReplay(scores),
    firstFrameMs: scores[0].duration,
    byGame: Array.from(grouped, ([game, rows]) => ({
      game,
      ...summarizeReplay(rows),
    })),
    measurements,
  };
}
