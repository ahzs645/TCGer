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
export type Consensus = { key: string; frames: number; held?: string };
export function observe(last: Consensus | undefined, choice: ScanChoice) {
  const card = choice.cards[0];
  const key =
    card && choice.confidence > 0 && !choice.reviewRequired
      ? JSON.stringify([card.tcg, card.id])
      : "";
  const frames = key ? (key === last?.key ? last.frames + 1 : 1) : 0;
  const accept = !!key && frames === 3 && key !== last?.held;
  return {
    key,
    frames,
    accept,
    held: accept ? key : key ? last?.held : undefined,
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
  corrected?: boolean;
};
export async function identify(
  client: Client,
  photo: Photo,
  options: ScanRequest,
  signal?: AbortSignal,
): Promise<ScanChoice> {
  if (options.engine === "local") {
    if (!client.apple)
      throw new Error("This installation has no on-device model.");
    return client.apple.invoke(
      "recognize",
      { ...options, uri: photo.uri },
      signal,
    );
  }
  if (!client.remote)
    throw new Error("Connect a server for image recognition.");
  const scanEngine = options.engine;
  const result = await client.remote.execute(
    (api) =>
      api.scan(
        photo.file,
        options.game,
        { scanEngine, setCodeHint: options.setCode || undefined },
        options.upload,
      ),
    signal,
  );
  const approved =
    result.meta?.catalogDecision?.accepted !== false && !!result.match;
  const confidence = result.match?.confidence ?? 0;
  return {
    cards: printingChoices(result),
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
      !Number.isFinite(f.duration) ||
      f.duration < 0 ||
      [f.actual, f.expected].some((s) => s != null && typeof s !== "string")
    )
      throw new Error("Invalid recording frame.");
    return { ...f, quad: f.quad ? safeQuad(f.quad) : undefined };
  });
  return { id, createdAt: new Date().toISOString(), frames };
}
