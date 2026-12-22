import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardGeometryResponse } from "@tcg/api-types";
import {
  CaptureCancelledError,
  CaptureGeneration,
  initialScannerEngine,
  localCardOutlines,
  resolveCaptureGeometry,
} from "./capture-geometry";
import type { VideoQuad } from "./scan-types";

const localQuad: VideoQuad = [
  { x: 5, y: 5 },
  { x: 95, y: 5 },
  { x: 95, y: 195 },
  { x: 5, y: 195 },
];
const response = (): CardGeometryResponse =>
  ({
    image: { width: 100, height: 200 },
    detections: [
      {
        id: "1",
        confidence: 0.9,
        quad: [
          { x: -0.01, y: 0.1 },
          { x: 0.9, y: 0.05 },
          { x: 1.01, y: 0.9 },
          { x: 0.05, y: 0.95 },
        ],
      },
    ],
  }) as CardGeometryResponse;
const options = () => ({
  engine: "precision" as const,
  connected: true,
  demo: false,
  available: true,
  width: 100,
  height: 200,
  request: new CaptureGeneration().begin(),
  server: async () => response(),
  local: async () => [localQuad],
});

test("new connected users default to precision while an explicit local choice survives reconnects", () => {
  assert.equal(initialScannerEngine(null, true), "precision");
  assert.equal(initialScannerEngine("local", true), "local");
  assert.equal(initialScannerEngine("precision", false), "local");
  assert.equal(
    initialScannerEngine("unrecognized-old-value", true),
    "precision",
  );
});

test("local-only, demo, disconnected and unready captures do not upload", async () => {
  for (const mode of [
    { engine: "local" as const },
    { demo: true },
    { connected: false },
    { available: false },
  ]) {
    let calls = 0;
    const result = await resolveCaptureGeometry({
      ...options(),
      ...mode,
      server: async () => {
        calls++;
        return response();
      },
    });
    assert.equal(calls, 0);
    assert.equal(result.provider, "local");
    assert.deepEqual(result.quads, [localQuad]);
  }
});

test("server coordinates map to the exact frozen photo without clamping exterior corners", async () => {
  const result = await resolveCaptureGeometry(options());
  assert.equal(result.provider, "precision");
  assert.deepEqual(result.quads[0], [
    { x: -1, y: 20 },
    { x: 90, y: 10 },
    { x: 101, y: 180 },
    { x: 5, y: 190 },
  ]);
  assert.match(result.notice, /printed orientation/);
});

test("zero detections and wrong-source dimensions fall back truthfully", async () => {
  const empty = response();
  empty.detections = [];
  const wrongSource = response();
  wrongSource.image.width = 200;
  for (const body of [empty, wrongSource]) {
    const result = await resolveCaptureGeometry({
      ...options(),
      server: async () => body,
    });
    assert.equal(result.provider, "local");
    assert.deepEqual(result.quads, [localQuad]);
    assert.match(result.notice, /no card|could not be applied/);
  }
});

test("an unavailable or timed-out service preserves the usable local result and its status", async () => {
  const timeout = new Error("timeout");
  timeout.name = "GeometryTimeoutError";
  for (const error of [new Error("HTTP 503"), timeout]) {
    const result = await resolveCaptureGeometry({
      ...options(),
      server: async () => {
        throw error;
      },
    });
    assert.equal(result.provider, "local");
    assert.match(result.notice, /could not be applied|timed out/);
  }
});

test("manual edits invalidate an in-flight result even if its transport ignores cancellation", async () => {
  const generation = new CaptureGeneration();
  let finish!: (result: CardGeometryResponse) => void;
  let fallbackCalls = 0;
  const pending = resolveCaptureGeometry({
    ...options(),
    request: generation.begin(),
    server: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    local: async () => {
      fallbackCalls++;
      return [localQuad];
    },
  });
  generation.invalidate();
  finish(response());
  await assert.rejects(pending, CaptureCancelledError);
  assert.equal(fallbackCalls, 0);
});

test("A to B to A source changes cannot publish an older A result", async () => {
  const generation = new CaptureGeneration();
  const firstA = generation.begin();
  const sourceB = generation.begin();
  const currentA = generation.begin();
  assert.equal(firstA.signal.aborted, true);
  assert.equal(sourceB.current(), false);
  assert.equal(currentA.current(), true);
  assert.throws(() => firstA.assertCurrent(), CaptureCancelledError);
});

test("session identity protects both late success and late error; neither triggers another image path", async () => {
  for (const rejected of [false, true]) {
    let sessionCurrent = true;
    let settle!: () => void;
    let fallbackCalls = 0;
    const pending = resolveCaptureGeometry({
      ...options(),
      request: new CaptureGeneration().begin(() => sessionCurrent),
      server: () =>
        new Promise((resolve, reject) => {
          settle = () =>
            rejected ? reject(new Error("late 503")) : resolve(response());
        }),
      local: async () => {
        fallbackCalls++;
        return [localQuad];
      },
    });
    sessionCurrent = false;
    settle();
    await assert.rejects(pending, CaptureCancelledError);
    assert.equal(fallbackCalls, 0);
  }
});

test("a stale local fallback cannot overwrite newer manually corrected corners", async () => {
  const generation = new CaptureGeneration();
  let finish!: (quads: VideoQuad[]) => void;
  const pending = resolveCaptureGeometry({
    ...options(),
    engine: "local",
    request: generation.begin(),
    local: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  generation.invalidate();
  finish([localQuad]);
  await assert.rejects(pending, CaptureCancelledError);
});

test("local outlines use detected cards and never invent a page of cards", async () => {
  const manual = localQuad.map((point) => ({ ...point, x: 1 })) as VideoQuad;
  const outlines = (page: boolean, detect: () => Promise<VideoQuad[]>) =>
    localCardOutlines({
      page,
      request: new CaptureGeneration().begin(),
      detect,
      manualBox: () => manual,
    });
  const failed = async () => {
    throw new Error("model unavailable");
  };

  for (const page of [true, false]) {
    assert.deepEqual(await outlines(page, async () => [localQuad]), {
      quads: [localQuad],
      problem: null,
    });
    const quads = page ? [] : [manual];
    assert.deepEqual(await outlines(page, async () => []), {
      quads,
      problem: "none",
    });
    assert.deepEqual(await outlines(page, failed), {
      quads,
      problem: "unavailable",
    });
  }
});

test("local outlines from a replaced capture are discarded", async () => {
  for (const fails of [false, true]) {
    const captures = new CaptureGeneration();
    await assert.rejects(
      localCardOutlines({
        page: true,
        request: captures.begin(),
        detect: async () => {
          captures.invalidate();
          if (fails) throw new Error("late failure");
          return [localQuad];
        },
        manualBox: () => localQuad,
      }),
      CaptureCancelledError,
    );
  }
});
