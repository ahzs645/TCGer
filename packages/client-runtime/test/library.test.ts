import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { openClient } from "../src/library";
import { demoLibrary, localLibrary, type Documents } from "../src/local";
import {
  nativeTransport,
  normalizeServer,
  SessionChangedError,
} from "../src/transport";
import { serverLibrary, signIn } from "../src/remote";

const fixture = JSON.parse(
  readFileSync(
    new URL(
      "../../../mobile-parity/fixtures/portable-backup-merge-v2.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const base = "https://example.test/api";
function device() {
  let raw: string | null = null;
  let id = 1;
  const store: Documents = {
    read: async () => raw,
    write: async (input) => {
      raw = input;
    },
    newId: () => String(id++),
  };
  return store;
}

test("local saves serialize, survive relaunch and remain unchanged on a write failure", async () => {
  const store = device();
  const client = openClient(localLibrary(store));
  await Promise.all(
    (["binders", "wishlists"] as const).map((kind) =>
      client.change({ type: "create", kind, name: "One", colorHex: "112233" }),
    ),
  );
  const initial = await client.load();
  assert.equal(initial.binders.length, 1);
  assert.equal(initial.wishlists.length, 1);
  const card = {
    id: "sv/1",
    name: "Pikachu",
    tcg: "pokemon",
    printingKey: "pokemon:sv/1",
  };
  await client.change({
    type: "add",
    kind: "binders",
    id: initial.binders[0].id,
    card,
    quantity: 2,
  });
  await client.change({
    type: "add",
    kind: "wishlists",
    id: initial.wishlists[0].id,
    card,
    quantity: 3,
  });
  await client.change({ type: "preferences", values: { showPricing: false } });
  const before = await store.read();
  store.write = async () => {
    throw new Error("storage full");
  };
  await assert.rejects(
    client.change({
      type: "rename",
      kind: "binders",
      id: initial.binders[0].id,
      name: "Two",
    }),
    /storage full/,
  );
  assert.equal(await store.read(), before);
  await client.close();
  const reopened = openClient(localLibrary(store));
  const snapshot = await reopened.load();
  assert.equal(snapshot.binders[0].name, "One");
  assert.equal(snapshot.binders[0].cards.length, 2);
  assert.equal(snapshot.wishlists[0].cards[0].owned, 2);
  assert.equal(snapshot.preferences.showPricing, false);
  assert.equal(
    (await reopened.search("PIKACHU"))[0].printingKey,
    card.printingKey,
  );
  await reopened.close();
});

test("portable imports move a physical copy once, preserve unrelated data and reject malformed backups", async () => {
  const store = device();
  const client = openClient(localLibrary(store));
  const backup = client.backup!;
  const { before, incoming, expected } = fixture;
  await backup.merge({
    ...before,
    sections: { ...before.sections, unrecognized: { future: true } },
  });
  await backup.merge(incoming);
  await backup.merge(incoming);
  const result = await backup.export();
  assert.deepEqual(
    result.binders.map((b) => b.id),
    expected.binderIDs,
  );
  const copies = result.binders.flatMap((b) => b.cards);
  assert.deepEqual(
    copies.map((c) => c.id).sort(),
    expected.copyIDs.slice().sort(),
  );
  assert.equal(
    result.binders.find((b) => b.id === "moved-binder")!.cards[0].id,
    expected.movedCopyID,
  );
  assert.equal(
    copies.find((c) => c.id === expected.updatedCopyID)!.price,
    expected.updatedPrice,
  );
  assert.deepEqual(result.sections.unrecognized, { future: true });
  await assert.rejects(backup.merge({ ...incoming, formatVersion: 500 }));
  assert.deepEqual(await backup.export(), result);
  await client.close();
});

test("demo and device storage stay independent", async () => {
  const a = openClient(demoLibrary());
  const b = openClient(localLibrary(device()));
  assert.ok((await a.search("Pikachu")).length);
  assert.deepEqual(await b.search("Pikachu"), []);
  assert.equal(a.backup, undefined);
  assert.equal(b.remote, undefined);
  await Promise.all([a.close(), b.close()]);
});

test("sign-in preserves API prefix, sends origin and validates the session without persisting credentials", async () => {
  assert.equal(normalizeServer("  https://EXAMPLE.test/api///"), base);
  for (const url of [
    "http://example.test",
    "https://password@example.test",
    "https://example.test/#x",
    "https://example.test/?token=x",
  ])
    assert.throws(() => normalizeServer(url));
  const token = await signIn(
    base,
    " me ",
    "pass",
    undefined,
    async (input, init) => {
      assert.equal(input, base + "/auth/sign-in/username");
      assert.equal(
        new Headers(init?.headers).get("Origin"),
        "https://example.test",
      );
      assert.equal(init?.credentials, "omit");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        username: "me",
        password: "pass",
      });
      return Response.json({ token: "session", user: { id: "me", extra: 42 } });
    },
  );
  assert.equal(token, "session");
  await assert.rejects(
    signIn(base, "me", "pass", undefined, async () =>
      Response.json({ token: "", user: { id: "me" } }),
    ),
    /valid session/,
  );
});

test("native credentials cannot cross servers or sessions, including delayed body decoding", async () => {
  let calls = 0;
  const transport = nativeTransport(base, "first", async (_url, init) => {
    calls++;
    assert.equal(init?.credentials, "omit");
    return Response.json({ secret: "private" });
  });
  const headers = { Authorization: "Bearer first" };
  await assert.rejects(
    transport.request("https://different.test/api/collections", { headers }),
    SessionChangedError,
  );
  await assert.rejects(
    transport.request(base + "/collections", {
      headers: { Authorization: "Bearer second" },
    }),
    SessionChangedError,
  );
  const response = await transport.request(base + "/collections", { headers });
  const clone = response.clone();
  transport.close();
  await assert.rejects(response.json(), SessionChangedError);
  await assert.rejects(clone.json(), SessionChangedError);
  await assert.rejects(
    transport.request(base + "/collections", { headers }),
    SessionChangedError,
  );
  assert.equal(calls, 1);
});

test("closing the managed runtime interrupts pending requests and prevents publication", async () => {
  let signal: AbortSignal | undefined;
  const start = Promise.withResolvers<void>();
  const client = openClient(
    serverLibrary(
      nativeTransport(base, "token", (_url, init) => {
        signal = init?.signal ?? undefined;
        start.resolve();
        return new Promise((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }),
      "token",
    ),
  );
  const rejected = assert.rejects(client.search("example"));
  await start.promise;
  await client.close();
  await rejected;
  assert.equal(signal?.aborted, true);
});

test("requests surface incomplete provider results and never replay failed writes", async () => {
  let calls = 0;
  const client = openClient(
    serverLibrary(
      nativeTransport(base, "token", async (_url, init) => {
        calls++;
        if (init?.method === "POST") throw new Error("connection lost");
        return Response.json({ cards: [], failedProviders: ["pokemon"] });
      }),
      "token",
    ),
  );
  await assert.rejects(client.search("abc"), /incomplete/);
  await assert.rejects(
    client.change({
      type: "create",
      kind: "binders",
      name: "A",
      colorHex: "112233",
    }),
    /connection lost/,
  );
  assert.equal(calls, 2);
  await client.close();
});

test("editing, moving and removing one local copy never changes its sibling", async () => {
  const store = device();
  const client = openClient(localLibrary(store));
  await client.backup!.merge(fixture.before);
  const before = await client.backup!.export();
  const original = before.binders.find((b) => b.id === "fixture-binder")!;
  const other = original.cards.find((row) => row.id === "pokemon-copy-1");
  await client.change({
    type: "editCopy",
    kind: "binders",
    id: original.id!,
    targetId: "unrelated-binder",
    copyId: "pokemon-copy-2",
    condition: "NM",
    language: "en",
    notes: "Signed",
  });
  const after = await client.backup!.export();
  const target = after.binders.find((b) => b.id === "unrelated-binder")!;
  assert.equal(
    target.cards.find((c) => c.id === "pokemon-copy-2")?.details.notes,
    "Signed",
  );
  assert.deepEqual(
    after.binders
      .flatMap((b) => b.cards)
      .find((c) => c.id === "pokemon-copy-1"),
    other,
  );
  await client.change({
    type: "removeCopy",
    kind: "binders",
    id: target.id!,
    copyId: "pokemon-copy-2",
  });
  const saved = await client.backup!.export();
  assert.deepEqual(
    saved.binders
      .flatMap((b) => b.cards)
      .find((c) => c.id === "pokemon-copy-1"),
    other,
  );
  assert.equal(
    saved.binders
      .flatMap((b) => b.cards)
      .some((c) => c.id === "pokemon-copy-2"),
    false,
  );
  await client.close();
});

test("an invalid or partial server payload cannot become an empty collection", async () => {
  const client = openClient(
    serverLibrary(
      nativeTransport(base, "token", async (input) => {
        if (String(input).endsWith("/collections"))
          return Response.json([{ id: "missing-cards", name: "Malformed" }]);
        if (String(input).endsWith("/wishlists")) return Response.json([]);
        if (String(input).includes("/cards/search"))
          return Response.json({ cards: [{ name: "No ID" }] });
        return Response.json({ showPricing: true, showCardNumbers: true });
      }),
      "token",
    ),
  );
  await assert.rejects(client.load(), /invalid binders/);
  await assert.rejects(client.search("x"), /invalid search results/);
  await client.close();
});

test("imported wishlists respect exact printing, base card and game boundaries", async () => {
  const client = openClient(localLibrary(device()));
  const card = {
    id: "first",
    name: "Example",
    tcg: "pokemon",
    baseExternalId: "base",
  };
  const wish = { card: { ...card, id: "second" } };
  await client.backup!.merge({
    formatVersion: 2,
    exportedAt: "2026-01-01T00:00:00Z",
    binders: [
      {
        name: "Binder",
        cards: [
          { card, quantity: 2 },
          { card: { ...card, tcg: "magic" }, quantity: 1 },
        ],
      },
    ],
    wishlists: [
      { name: "Any", matchAnyPrinting: true, cards: [wish] },
      { name: "Exact", matchAnyPrinting: false, cards: [wish] },
    ],
  });
  const data = await client.load();
  assert.equal(data.wishlists.find((w) => w.name === "Any")?.cards[0].owned, 2);
  assert.equal(
    data.wishlists.find((w) => w.name === "Exact")?.cards[0].owned,
    0,
  );
  await client.close();
});

test("storage changes address the slot and placement, never the owned copy endpoint", async () => {
  const calls: Array<[string, string, unknown]> = [];
  const transport = nativeTransport(base, "token", async (input, init) => {
    calls.push([
      String(input).slice(base.length),
      init?.method ?? "GET",
      init?.body ? JSON.parse(String(init.body)) : undefined,
    ]);
    return init?.method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json({});
  });
  const client = openClient(serverLibrary(transport, "token"));
  await client.remote!.perform({
    type: "compartment",
    containerId: "box",
    label: "A",
    order: 0,
    rows: 2,
    columns: 3,
  });
  await client.remote!.perform({
    type: "place",
    compartmentId: "A",
    slotIndex: 5,
    collectionEntryId: "copy-1",
  });
  await client.remote!.perform({ type: "unplace", id: "placed/1" });
  assert.deepEqual(calls, [
    [
      "/storage/compartments",
      "POST",
      {
        containerId: "box",
        label: "A",
        order: 0,
        rows: 2,
        columns: 3,
        capacity: 6,
      },
    ],
    [
      "/storage/placements",
      "POST",
      {
        compartmentId: "A",
        slotIndex: 5,
        collectionEntryId: "copy-1",
        quantity: 1,
      },
    ],
    ["/storage/placements/placed%2F1", "DELETE", undefined],
  ]);
  await client.close();
});

test("photo review requests the chosen game and exposes only distinct, resolved printing choices", async () => {
  const photo = new File(["sample"], "card.jpg", { type: "image/jpeg" });
  const match = {
    tcg: "pokemon",
    name: "Pikachu",
    externalId: "family",
    requiresPrintingChoice: true,
  };
  const transport = nativeTransport(base, "token", async (input, init) => {
    assert.equal(String(input), base + "/cards/scan?tcg=pokemon");
    assert.equal((init?.body as FormData).get("image") instanceof File, true);
    assert.equal((init?.body as FormData).has("saveDebugCapture"), false);
    const prints = [
      { externalId: "sv1-1", setCode: "SV1" },
      { externalId: "sv2-1", setCode: "SV2" },
    ];
    return Response.json({
      match,
      candidates: [
        { ...match, printings: prints },
        { ...match, printings: prints.slice(0, 1) },
      ],
    });
  });
  const client = openClient(serverLibrary(transport, "token"));
  const cards = await client.remote!.scan(photo, "pokemon");
  assert.deepEqual(
    cards.map((c) => c.id),
    ["sv1-1", "sv2-1"],
  );
  await client.close();
});
