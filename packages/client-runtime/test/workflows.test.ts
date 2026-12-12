import assert from "node:assert/strict";
import { test } from "node:test";
import { openClient } from "../src/library";
import { localLibrary } from "../src/local";
import { scopedStore, submitOnce } from "../src/inventory";
import {
  intakeBody,
  moneyCents,
  type InventoryCommand,
} from "../src/operations";
import {
  bounds,
  grid,
  observe,
  pageInput,
  readRecording,
  safeQuad,
  savedPocket,
  identify,
} from "../src/scanner";
import { simulate, sets, bestPull, possiblePackCards } from "../src/packs";
import { makeBinderPagesApi } from "../src/api/binder-pages";
import { serverLibrary } from "../src/remote";

const card = { id: "sv1-1", name: "Pikachu", tcg: "pokemon" };
function memory() {
  const data = new Map<string, string>();
  return {
    read: async (k: string) => data.get(k) ?? null,
    write: async (k: string, v: string) => {
      data.set(k, v);
    },
  };
}
const intake: InventoryCommand = {
  type: "intake",
  input: {
    operationId: "op",
    collectionId: "1",
    source: "scanner",
    rows: [{ rowId: "r1", card, quantity: 2 }],
  },
};
test("physical intake and sales replay through SQLite documents after reload", async () => {
  let id = 0;
  const db = memory();
  const connect = () =>
    openClient(
      localLibrary({
        read: () => db.read("doc"),
        write: (v) => db.write("doc", v),
        newId: () => String(++id),
      }),
    );
  const client = connect();
  await client.change({
    type: "create",
    kind: "binders",
    name: "Binder",
    colorHex: "123456",
  });
  const receipt = await client.localCommit!(intake);
  assert.ok("entryIds" in receipt);
  assert.equal(receipt.entryIds.length, 2);
  await client.close();
  const reopened = connect();
  assert.deepEqual(await reopened.localCommit!(intake), receipt);
  assert.equal((await reopened.load()).binders[0].cards.length, 2);
  const sale: InventoryCommand = {
    type: "sale",
    input: {
      operationId: "sale",
      collectionId: "1",
      copyIds: [receipt.entryIds[0]],
      amount: 12.34,
      currency: "USD",
      removeFromInventory: true,
    },
  };
  const sold = await reopened.localCommit!(sale);
  assert.deepEqual(await reopened.localCommit!(sale), sold);
  await assert.rejects(
    reopened.localCommit!({ ...sale, input: { ...sale.input, amount: 3 } }),
    /different request/,
  );
  await assert.rejects(
    reopened.localCommit!({
      ...sale,
      input: { ...sale.input, operationId: "new" },
    }),
    /changed/,
  );
  assert.equal((await reopened.load()).binders[0].cards.length, 1);
  await reopened.close();
});
test("pending intake survives an ambiguous response, isolates accounts, and requires identical replay", async () => {
  const db = memory(),
    files = scopedStore(db, "one");
  const receipt = { operationId: "op", rows: [], entryIds: ["a", "b"] };
  await assert.rejects(
    submitOnce(files, intake, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.deepEqual(await scopedStore(db, "one").get("pending", null), intake);
  assert.equal(await scopedStore(db, "two").get("pending", null), null);
  await assert.rejects(
    submitOnce(
      files,
      { type: "intake", input: { ...intake.input, operationId: "other" } },
      async () => receipt,
    ),
    /pending/,
  );
  await submitOnce(files, intake, async () => receipt);
  assert.equal(await files.get("pending", null), null);
  assert.deepEqual(await files.get("receipt", null), receipt);
});
test("cost amounts preserve exact cents, sealed deductions require a physical opening", () => {
  assert.equal(moneyCents("19.9"), 1990);
  assert.equal(moneyCents("0.29"), 29);
  for (const amount of ["-20", "1e3", "0.006", "12,90", "Infinity", "0"])
    assert.throws(() => moneyCents(amount));
  const linked = {
    ...intake.input,
    sealedInventoryId: "stock",
    openedQuantity: 1,
  };
  assert.throws(() => intakeBody(linked));
  assert.equal(
    intakeBody({ ...linked, source: "physical-opening" }).openedQuantity,
    1,
  );
});
test("multi-frame consensus suppresses held cards, unresolved printings and catalog rejections", async () => {
  const choice = { cards: [card], confidence: 0.9, diagnostics: {} };
  const first = observe(undefined, choice),
    second = observe(first, choice),
    third = observe(second, choice);
  assert.equal(second.accept, false);
  assert.equal(third.accept, true);
  assert.equal(observe(third, choice).accept, false);
  assert.equal(observe(second, { ...choice, reviewRequired: true }).frames, 0);
  assert.equal(
    observe(second, { ...choice, cards: [{ ...card, id: "other" }] }).frames,
    1,
  );
  const client = openClient(
    serverLibrary(
      {
        baseUrl: "https://example.test",
        request: async () =>
          Response.json({
            match: { ...card, externalId: card.id, confidence: 95 },
            candidates: [],
            meta: { catalogDecision: { accepted: false } },
          }),
      },
      "token",
    ),
  );
  const rejected = await identify(
    client,
    { uri: "", width: 10, height: 10, file: new File(["image"], "test.jpg") },
    {
      game: "pokemon",
      engine: "embedding",
      language: "en",
      interval: 500,
      setCode: "",
      autoOpen: true,
    },
  );
  assert.equal(rejected.reviewRequired, true);
  assert.equal(observe(second, rejected).accept, false);
  await client.close();
});
test("corrected binder corners preserve slot and revision and reject crossing outlines", () => {
  assert.throws(() => safeQuad([bounds[0], bounds[2], bounds[1], bounds[3]]));
  assert.equal(grid().length, 9);
  const input = pageInput(2, 7, [
    { index: 5, quad: grid()[5], selected: card },
    { index: 1, quad: bounds },
  ]);
  assert.equal(input.expectedRevision, 7);
  assert.equal(input.placements.length, 1);
  const reopened = savedPocket(input.placements[0]);
  assert.equal(reopened.index, 5);
  assert.deepEqual(reopened.quad, grid()[5]);
  assert.equal(reopened.selected?.id, card.id);
});
test("photo uploads use the revision returned by the placement write", async () => {
  const requests: RequestInit[] = [];
  const api = makeBinderPagesApi({
    baseUrl: "https://example.test",
    request: async (_, init) => {
      requests.push(init!);
      return Response.json({ revision: requests.length + 7 });
    },
  });
  await api.saveBinderPage(
    "token",
    "id",
    pageInput(1, 7, []),
    new Blob(["photo"]),
  );
  assert.equal((requests[1].body as FormData).get("expectedRevision"), "8");
});
test("recording imports only accept embedded JPEGs, never a remote URI or a local file path", () => {
  const frame = {
    game: "pokemon",
    duration: 4,
    image: "data:image/jpeg;base64,/9j/AA==",
  };
  assert.equal(
    readRecording({ frames: [frame] }, "id").frames[0].game,
    "pokemon",
  );
  for (const image of [
    "file:///secret",
    "https://example.test/photo",
    "data:text/html;base64,abcd",
  ])
    assert.throws(() => readRecording({ frames: [{ ...frame, image }] }, "id"));
});
test("simulations only draw from the selected set and have no physical inventory commands", () => {
  for (const pool of Object.keys(sets)) {
    const cards = new Set(possiblePackCards(pool).map((c) => c.id));
    const result = simulate(pool, 5, "run");
    assert.equal(result.packs.length, 5);
    assert.ok(
      result.packs
        .flat()
        .every((c) => cards.has(c.cardId) && c.collectorNumber),
    );
    assert.ok(cards.has(bestPull(result.packs.flat()).id));
    assert.equal("collectionId" in result, false);
  }
  assert.throws(() => simulate("unknown", 1, "bad"));
  assert.throws(() => simulate("base1", 11, "bad"));
});
