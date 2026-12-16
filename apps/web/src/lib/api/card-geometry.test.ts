import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CARD_GEOMETRY_PIPELINE,
  CARD_GEOMETRY_PROPOSAL_SHA256,
  CARD_GEOMETRY_REFINER_SHA256,
} from "@tcg/api-types";
import {
  createCardGeometryClient,
  GeometryTimeoutError,
} from "./card-geometry";
import { useAuthStore } from "@/stores/auth";
import { scanCardImageApi } from "./scan";

const fixture = () => ({
  schemaVersion: 1,
  pipeline: CARD_GEOMETRY_PIPELINE,
  image: { width: 400, height: 600 },
  detections: [
    {
      id: "card-1",
      confidence: 0.9,
      quad: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.1 },
        { x: 0.8, y: 0.9 },
        { x: 0.2, y: 0.9 },
      ],
    },
  ],
  timings: { proposalMs: 10, refinementMs: 15, totalMs: 25 },
  models: {
    proposalSha256: CARD_GEOMETRY_PROPOSAL_SHA256,
    refinerSha256: CARD_GEOMETRY_REFINER_SHA256,
  },
  printedOrientationKnown: false,
});
const photo = () => new Blob(["synthetic-photo"], { type: "image/jpeg" });
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

test("geometry client sends only the final image in authenticated multipart and accepts the raw contract", async () => {
  let calls = 0;
  const client = createCardGeometryClient(async (url, init) => {
    calls++;
    assert.ok(String(url).endsWith("/cards/scan/geometry"));
    assert.equal(init?.method, "POST");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer test-account",
    );
    assert.equal(new Headers(init?.headers).get("Content-Type"), null);
    assert.ok(init?.body instanceof FormData);
    assert.deepEqual([...init.body.keys()], ["image"]);
    assert.equal((init.body.get("image") as Blob).type, "image/jpeg");
    return json(fixture());
  });
  const result = await client.detect({ token: "test-account", image: photo() });
  assert.equal(calls, 1);
  assert.equal(result.printedOrientationKnown, false);
  assert.equal(result.detections.length, 1);
});

test("availability never attaches a photo and handles a warming service", async () => {
  const client = createCardGeometryClient(async (_url, init) => {
    assert.equal(init?.body, undefined);
    assert.equal(init?.method, undefined);
    return json({
      available: false,
      pipeline: CARD_GEOMETRY_PIPELINE,
      reason: "starting",
    });
  });
  assert.equal((await client.availability({ token: "test" })).available, false);
});

test("demo, absent credentials, empty and oversized images never call the transport", async () => {
  let calls = 0;
  const client = createCardGeometryClient(async () => {
    calls++;
    return json(fixture());
  });
  for (const token of ["", "demo-token-static"]) {
    await assert.rejects(client.detect({ token, image: photo() }));
    await assert.rejects(client.availability({ token }));
  }
  await assert.rejects(client.detect({ token: "test", image: new Blob() }));
  await assert.rejects(
    client.detect({
      token: "test",
      image: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]),
    }),
  );
  assert.equal(calls, 0);
});

test("wrong model identity, crossed corners and wrapped legacy responses are rejected", async () => {
  const wrongModel = fixture();
  wrongModel.models.refinerSha256 = "0".repeat(64);
  const crossed = fixture();
  const q = crossed.detections[0].quad;
  crossed.detections[0].quad = [q[0], q[2], q[1], q[3]];
  for (const body of [wrongModel, crossed, { data: fixture() }]) {
    await assert.rejects(
      createCardGeometryClient(async () => json(body)).detect({
        token: "test",
        image: photo(),
      }),
    );
  }
});

test("deadline covers a transport that ignores abort", async () => {
  const client = createCardGeometryClient(() => new Promise(() => {}));
  await assert.rejects(
    client.detect({ token: "test", image: photo(), timeoutMs: 10 }),
    GeometryTimeoutError,
  );
});

test("deadline also covers stalled JSON decoding", async () => {
  const response = json(fixture());
  response.json = () => new Promise(() => {});
  const client = createCardGeometryClient(async () => response);
  await assert.rejects(
    client.detect({ token: "test", image: photo(), timeoutMs: 10 }),
    GeometryTimeoutError,
  );
});

test("pre-cancelled work never starts a request and late responses cannot revive a cancelled request", async () => {
  const cancelled = new AbortController();
  cancelled.abort(new Error("source changed"));
  let calls = 0;
  let finish!: (response: Response) => void;
  const client = createCardGeometryClient(() => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await assert.rejects(
    client.detect({ token: "test", image: photo(), signal: cancelled.signal }),
    /source changed/,
  );
  assert.equal(calls, 0);
  const active = new AbortController();
  const pending = client.detect({
    token: "test",
    image: photo(),
    signal: active.signal,
  });
  active.abort(new Error("manual corner edit"));
  await assert.rejects(pending, /manual corner edit/);
  finish(json(fixture()));
  assert.equal(calls, 1);
});

test("default transport rejects late geometry after an account changes", async () => {
  const before = useAuthStore.getState();
  const originalFetch = globalThis.fetch;
  let finish!: (response: Response) => void;
  try {
    useAuthStore.setState({ token: "account-a", isAuthenticated: true });
    globalThis.fetch = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const pending = createCardGeometryClient().detect({
      token: "account-a",
      image: photo(),
    });
    useAuthStore.setState({ token: "account-b", isAuthenticated: true });
    finish(json(fixture()));
    await assert.rejects(pending, { name: "SessionChangedError" });
  } finally {
    globalThis.fetch = originalFetch;
    useAuthStore.setState(before);
  }
});

test("cancelling a final capture also cancels its selected server recognizer", async () => {
  const before = useAuthStore.getState();
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  try {
    useAuthStore.setState({
      token: "recognition-account",
      isAuthenticated: true,
    });
    globalThis.fetch = async (_input, init) => {
      assert.equal(init?.signal, controller.signal);
      return new Promise((_, reject) =>
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
          { once: true },
        ),
      );
    };
    const pending = scanCardImageApi({
      token: "recognition-account",
      file: new File([photo()], "card.jpg"),
      signal: controller.signal,
    });
    controller.abort(new Error("capture changed"));
    await assert.rejects(pending, /capture changed/);
  } finally {
    globalThis.fetch = originalFetch;
    useAuthStore.setState(before);
  }
});
