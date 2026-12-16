import assert from "node:assert/strict";
import test from "node:test";

import { handleDemoRequest } from "./demo-adapter";
import { useDemoStore } from "@/stores/demo-store";
import { systemGuideDefinitions } from "@/lib/guides/system-guides.generated";

test("previews, commits, records, and undoes a demo CSV import", async () => {
  useDemoStore.getState().init();
  useDemoStore.setState({ collectionHistory: [] });
  const binder = useDemoStore.getState().binders[0];
  assert.ok(binder);
  const copies = () =>
    useDemoStore
      .getState()
      .binders.reduce(
        (sum, entry) =>
          sum +
          entry.cards.reduce((cardSum, card) => cardSum + card.quantity, 0),
        0,
      );
  const beforeCopies = copies();
  const csv = [
    "tcg,external_id,card_name,set_code,set_name,rarity,quantity,condition,price",
    'pokemon,demo-import-001,"Imported, Demo Card",sv-test,Demo Set,Rare,2,Near Mint,4.25',
    'pokemon,demo-import-001,"Imported, Demo Card",sv-test,Demo Set,Rare,1,Near Mint,4.25',
  ].join("\n");
  const request = {
    content: csv,
    fileName: "demo.csv",
    format: "csv",
    options: { defaultBinderId: binder.id, createMissingBinders: false },
  };

  const previewResponse = await handleDemoRequest(
    "POST",
    "/collections/import/preview",
    request,
  );
  const preview = (await previewResponse.json()) as {
    valid: boolean;
    totalCopies: number;
    rows: Array<{ cardName: string }>;
  };
  assert.equal(previewResponse.status, 200);
  assert.equal(preview.valid, true);
  assert.equal(preview.totalCopies, 3);
  assert.equal(preview.rows.length, 1);
  assert.equal(preview.rows[0]?.cardName, "Imported, Demo Card");
  assert.equal(copies(), beforeCopies);

  const commitResponse = await handleDemoRequest(
    "POST",
    "/collections/import/commit",
    request,
  );
  const committed = (await commitResponse.json()) as {
    importedCopies: number;
  };
  assert.equal(commitResponse.status, 200);
  assert.equal(committed.importedCopies, 3);
  assert.equal(copies(), beforeCopies + 3);

  const historyResponse = await handleDemoRequest(
    "GET",
    "/collections/history?limit=10",
  );
  const history = (await historyResponse.json()) as {
    entries: Array<{ id: string; operationKind: string; canUndo: boolean }>;
  };
  assert.equal(history.entries[0]?.operationKind, "import");
  assert.equal(history.entries[0]?.canUndo, true);

  const undoResponse = await handleDemoRequest(
    "POST",
    `/collections/history/${history.entries[0]!.id}/undo`,
    { idempotencyKey: "demo-test-undo-key" },
  );
  assert.equal(undoResponse.status, 200);
  assert.equal(copies(), beforeCopies);

  const afterUndo = (await (
    await handleDemoRequest("GET", "/collections/history")
  ).json()) as {
    entries: Array<{ operationKind: string; canUndo: boolean }>;
  };
  assert.equal(afterUndo.entries[0]?.operationKind, "undo");
  assert.equal(afterUndo.entries[1]?.canUndo, false);
});

test("demo import template is valid CSV and unsupported formats are explicit", async () => {
  const template = await handleDemoRequest(
    "GET",
    "/collections/import/template",
  );
  const headers = (await template.text()).trim().split(",");
  assert.equal(template.status, 200);
  assert.equal(
    headers.filter((header) => header === "collector_number").length,
    1,
  );

  const unsupported = await handleDemoRequest(
    "POST",
    "/collections/import/preview",
    { content: "[]", format: "json" },
  );
  const payload = (await unsupported.json()) as {
    valid: boolean;
    issues: Array<{ message: string }>;
  };
  assert.equal(unsupported.status, 422);
  assert.equal(payload.valid, false);
  assert.match(
    payload.issues[0]?.message ?? "",
    /offline demo imports TCGer CSV/i,
  );
});

test("returns only supported data sources for the demo settings screen", async () => {
  const response = await handleDemoRequest("GET", "/settings/source-defaults");
  const sources = (await response.json()) as Record<string, unknown>;

  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(sources).sort(), [
    "pokemon",
    "scryfall",
    "tcgdex",
    "yugioh",
  ]);
});

test("hides server-only price sources when the demo has no server", async () => {
  const response = await handleDemoRequest("GET", "/prices/sources");
  const catalog = (await response.json()) as {
    sources: Array<{ id: string; requiresServer: boolean }>;
  };

  assert.equal(response.status, 200);
  assert.deepEqual(catalog.sources, [
    {
      id: "automatic",
      label: "Saved catalog prices",
      description: "Use the prices included with the offline demo catalog.",
      games: [],
      requiresServer: false,
    },
  ]);
});

test("keeps general settings separate from source defaults", async () => {
  const response = await handleDemoRequest("GET", "/settings");
  const settings = (await response.json()) as Record<string, unknown>;

  assert.equal(response.status, 200);
  assert.equal(settings.appName, "TCGer Demo");
  assert.equal("scryfall" in settings, false);
});

test("validates demo source connectivity requests", async () => {
  const valid = await handleDemoRequest("POST", "/settings/test-source", {
    source: "scryfall",
  });
  const invalid = await handleDemoRequest("POST", "/settings/test-source", {
    source: "unknown",
  });

  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { ok: true, latencyMs: 0 });
  assert.equal(invalid.status, 400);
});

test("persists demo tags and settings without echoing unsupported fields", async () => {
  useDemoStore.setState({ tags: [] });
  const beforeSettings = useDemoStore.getState().settings;

  const invalidTag = await handleDemoRequest("POST", "/collections/tags", {
    label: "   ",
  });
  assert.equal(invalidTag.status, 400);
  assert.deepEqual(useDemoStore.getState().tags, []);

  const created = await handleDemoRequest("POST", "/collections/tags", {
    label: " Illustration Rare ",
    colorHex: "aabbcc",
  });
  const tag = (await created.json()) as { id: string; label: string };
  assert.equal(created.status, 201);
  assert.equal(tag.label, "Illustration Rare");

  const listed = await handleDemoRequest("GET", "/collections/tags");
  assert.deepEqual(await listed.json(), [
    { ...useDemoStore.getState().tags[0], colorHex: "aabbcc" },
  ]);

  const updated = await handleDemoRequest("PATCH", "/settings", {
    appName: "Persistent Demo",
    scryfallApiBaseUrl: "https://catalog.example.test",
    unsupportedSetting: "must-not-echo",
  });
  const settings = (await updated.json()) as Record<string, unknown>;
  assert.equal(settings.appName, "Persistent Demo");
  assert.equal(settings.scryfallApiBaseUrl, "https://catalog.example.test");
  assert.equal("unsupportedSetting" in settings, false);

  const reread = await handleDemoRequest("GET", "/settings");
  assert.deepEqual(await reread.json(), useDemoStore.getState().settings);
  useDemoStore.setState({ tags: [], settings: beforeSettings });
});

test("creates and updates every binder metadata field exposed by the web UI", async () => {
  const createdResponse = await handleDemoRequest("POST", "/collections", {
    name: "Metadata Binder",
    description: "Created description",
    colorHex: "112233",
    defaultCondition: "Near Mint",
    containerType: "binder",
    imageUrl: "https://example.com/created.jpg",
    associatedTcg: "pokemon",
    associatedSetCode: "sv3pt5",
    associatedSetName: "151",
  });
  assert.equal(createdResponse.status, 200);
  const created = (await createdResponse.json()) as { id: string };

  const patchedResponse = await handleDemoRequest(
    "PATCH",
    `/collections/${created.id}`,
    {
      name: "Updated Binder",
      description: "Updated description",
      colorHex: "AABBCC",
      defaultCondition: null,
      containerType: "zip-binder",
      imageUrl: "https://example.com/updated.jpg",
      associatedTcg: "magic",
      associatedSetCode: "mh2",
      associatedSetName: "Modern Horizons 2",
      isPublic: true,
      rotateShareToken: true,
    },
  );
  assert.equal(patchedResponse.status, 200);
  const binder = (await patchedResponse.json()) as Record<string, unknown>;
  assert.equal(binder.name, "Updated Binder");
  assert.equal(binder.description, "Updated description");
  assert.equal(binder.colorHex, "AABBCC");
  assert.equal(binder.defaultCondition, undefined);
  assert.equal(binder.containerType, "zip-binder");
  assert.equal(binder.imageUrl, "https://example.com/updated.jpg");
  assert.equal(binder.associatedTcg, "magic");
  assert.equal(binder.associatedSetCode, "mh2");
  assert.equal(binder.associatedSetName, "Modern Horizons 2");
  assert.equal(binder.isPublic, true);
  assert.match(String(binder.shareToken), /^demo-share-/);

  const missing = await handleDemoRequest(
    "PATCH",
    "/collections/not-a-real-binder",
    { description: "must not report success" },
  );
  assert.equal(missing.status, 404);
});

test("reports demo health capabilities and meaningful seeded print options", async () => {
  const health = await handleDemoRequest("GET", "/health");
  const healthPayload = (await health.json()) as {
    status: string;
    features: Record<string, boolean>;
  };
  assert.equal(health.status, 200);
  assert.equal(healthPayload.status, "ok");
  assert.equal(healthPayload.features.decks, true);
  assert.equal(healthPayload.features.notifications, false);

  const prints = await handleDemoRequest(
    "GET",
    "/cards/pokemon/pkm-001/prints",
  );
  const printPayload = (await prints.json()) as {
    mode: string;
    total: number;
    prints: Array<{ id: string; name: string }>;
  };
  assert.equal(prints.status, 200);
  assert.equal(printPayload.mode, "simple");
  assert.equal(printPayload.total, printPayload.prints.length);
  assert.ok(printPayload.prints.length > 0);
  assert.ok(printPayload.prints.every((card) => card.name === "Charizard ex"));
});

test("lists collection guides and follows one idempotently", async () => {
  useDemoStore.setState({ initialized: true, wishlists: [] });
  const list = await handleDemoRequest("GET", "/guides");
  const guides = (await list.json()) as Array<{
    slug: string;
    followed: boolean;
  }>;
  assert.equal(guides.length, systemGuideDefinitions.length);
  assert.ok(guides.some((guide) => guide.slug === "pokemon-delta-species"));
  assert.ok(guides.some((guide) => guide.slug === "magic-showcase"));
  assert.ok(guides.some((guide) => guide.slug === "yugioh-ghost-rares"));

  const first = await handleDemoRequest(
    "POST",
    "/guides/pokemon-clay-art/follow",
    {},
  );
  assert.equal(first.status, 201);
  const followed = (await first.json()) as {
    wishlistId: string;
    guide: { followed: boolean };
  };
  assert.equal(followed.guide.followed, true);

  const second = await handleDemoRequest(
    "POST",
    "/guides/pokemon-clay-art/follow",
    {},
  );
  const repeated = (await second.json()) as {
    wishlistId: string;
    created: boolean;
  };
  assert.equal(second.status, 200);
  assert.equal(repeated.created, false);
  assert.equal(repeated.wishlistId, followed.wishlistId);
});

test("searches curated cards across every collection guide", async () => {
  const response = await handleDemoRequest(
    "GET",
    "/guides/cards?query=Connected%20Art&category=story",
  );
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    total: number;
    results: Array<{
      card: { id: string; name: string };
      matchedGuides: Array<{ groupLabel?: string }>;
    }>;
  };
  assert.equal(payload.total, 9);
  assert.equal(payload.results[0]?.card.id, "swsh12.5gg-GG26");
  assert.equal(
    payload.results[0]?.matchedGuides[0]?.groupLabel,
    "Crown Zenith nine-card scene",
  );
});

test("seeds analytics, price movers, and the finance ledger", async () => {
  useDemoStore.setState({ initialized: false });
  useDemoStore.getState().init();

  const historyResponse = await handleDemoRequest(
    "GET",
    "/analytics/value?period=30d",
  );
  const history = (await historyResponse.json()) as {
    history: Array<{ date: string; value: number }>;
    currentValue: number;
  };
  assert.equal(historyResponse.status, 200);
  assert.ok(history.history.length > 1);
  assert.ok(history.currentValue > 0);

  const breakdownResponse = await handleDemoRequest(
    "GET",
    "/analytics/value/breakdown",
  );
  const breakdown = (await breakdownResponse.json()) as {
    byTcg: Array<{ tcg: string; value: number; cardCount: number }>;
    topCards: Array<{ name: string }>;
  };
  assert.ok(breakdown.byTcg.length >= 3);
  assert.ok(breakdown.topCards.length > 0);

  const filteredGame = breakdown.byTcg[0]!.tcg;
  const filteredHistoryResponse = await handleDemoRequest(
    "GET",
    `/analytics/value?period=30d&tcg=${filteredGame}`,
  );
  const filteredHistory = (await filteredHistoryResponse.json()) as {
    currentValue: number;
  };
  assert.equal(filteredHistory.currentValue, breakdown.byTcg[0]!.value);

  const filteredRarityResponse = await handleDemoRequest(
    "GET",
    `/analytics/distribution?by=rarity&tcg=${filteredGame}`,
  );
  const filteredRarity = (await filteredRarityResponse.json()) as {
    entries: Array<{ count: number }>;
    total: number;
  };
  assert.equal(filteredRarity.total, breakdown.byTcg[0]!.cardCount);
  assert.equal(
    filteredRarity.entries.reduce((sum, entry) => sum + entry.count, 0),
    breakdown.byTcg[0]!.cardCount,
  );

  const moversResponse = await handleDemoRequest(
    "GET",
    "/prices/analytics/movers?period=30",
  );
  const movers = (await moversResponse.json()) as {
    gainers: unknown[];
    losers: unknown[];
  };
  assert.ok(movers.gainers.length > 0);
  assert.ok(movers.losers.length > 0);

  const transactionsResponse = await handleDemoRequest(
    "GET",
    "/finance/transactions",
  );
  const transactions = (await transactionsResponse.json()) as Array<{
    type: string;
  }>;
  assert.deepEqual(
    new Set(transactions.map((transaction) => transaction.type)),
    new Set(["purchase", "sale", "trade"]),
  );

  const currencySummaryResponse = await handleDemoRequest(
    "GET",
    "/finance/summary/by-currency",
  );
  const currencySummary = (await currencySummaryResponse.json()) as {
    byCurrency: Array<{ currency: string }>;
    transactionCount: number;
  };
  assert.equal(currencySummary.transactionCount, transactions.length);
  assert.deepEqual(
    currencySummary.byCurrency.map((entry) => entry.currency),
    ["USD"],
  );

  const linkedPurchaseResponse = await handleDemoRequest(
    "POST",
    "/finance/transactions",
    {
      type: "purchase",
      collectionEntryId: "demo-copy-darkrai",
      cardId: "demo-card-darkrai",
      externalId: "dp24",
      cardName: "Darkrai",
      tcg: "pokemon",
      quantity: 1,
      amount: 18.5,
      currency: "CAD",
      sourceUrl: "https://example.com/receipt/42",
      date: "2026-08-01T12:00:00.000Z",
    },
  );
  assert.equal(linkedPurchaseResponse.status, 201);
  const linkedPurchase = (await linkedPurchaseResponse.json()) as {
    id: string;
    collectionEntryId: string;
    amount: number;
    sourceUrl?: string;
  };
  assert.equal(linkedPurchase.collectionEntryId, "demo-copy-darkrai");

  const filteredTransactionsResponse = await handleDemoRequest(
    "GET",
    "/finance/transactions?collectionEntryId=demo-copy-darkrai",
  );
  const filteredTransactions =
    (await filteredTransactionsResponse.json()) as Array<{
      id: string;
    }>;
  assert.deepEqual(
    filteredTransactions.map((entry) => entry.id),
    [linkedPurchase.id],
  );

  const updatedPurchaseResponse = await handleDemoRequest(
    "PATCH",
    `/finance/transactions/${linkedPurchase.id}`,
    { amount: 20, currency: "USD", sourceUrl: null },
  );
  assert.equal(updatedPurchaseResponse.status, 200);
  const updatedPurchase = (await updatedPurchaseResponse.json()) as {
    amount: number;
    currency: string;
    sourceUrl?: string;
  };
  assert.equal(updatedPurchase.amount, 20);
  assert.equal(updatedPurchase.currency, "USD");
  assert.equal(updatedPurchase.sourceUrl, undefined);

  const invalidTransactionResponse = await handleDemoRequest(
    "POST",
    "/finance/transactions",
    { type: "purchase", amount: 0 },
  );
  assert.equal(invalidTransactionResponse.status, 400);
});

test("local card PATCH clears tags, preserves omitted tags and metadata, and moves without crossing games", async () => {
  useDemoStore.getState().init();
  const source = useDemoStore.getState().binders[0]!;
  const target = {
    id: await useDemoStore.getState().addBinder("Review target", "#123456"),
  };
  const tag = useDemoStore
    .getState()
    .addTag({ label: "Review tag", colorHex: "123456" });
  const payload = {
    cardId: "review-001",
    quantity: 2,
    tags: [tag.id],
    cardData: {
      externalId: "review-001",
      name: "Review Pokemon",
      tcg: "pokemon",
      baseExternalId: "review-base",
      printingKey: "review-print",
      imageUrl: "https://example.test/card.png",
    },
  };
  await handleDemoRequest("POST", `/collections/${source.id}/cards`, payload);
  await handleDemoRequest("POST", `/collections/${target.id}/cards`, {
    ...payload,
    quantity: 1,
    cardData: { ...payload.cardData, tcg: "magic", name: "Review Magic" },
  });
  const card = useDemoStore
    .getState()
    .binders.find((b) => b.id === source.id)!
    .cards.find((c) => c.cardId === "review-001" && c.tcg === "pokemon")!;
  assert.ok(card);
  assert.deepEqual(
    card.copies![0]!.tags.map((t) => t.id),
    [tag.id],
  );
  const copy = card.copies![0]!;
  const patch = async (body: unknown) => {
    const response = await handleDemoRequest(
      "PATCH",
      `/collections/${source.id}/cards/${copy.id}`,
      body,
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  await patch({ condition: "LP" });
  assert.deepEqual(
    useDemoStore
      .getState()
      .binders.find((b) => b.id === source.id)!
      .cards.find((c) => c.id === card.id)!
      .copies![0]!.tags.map((t) => t.id),
    [tag.id],
  );
  await patch({ tags: [] });
  const remaining = useDemoStore
    .getState()
    .binders.find((b) => b.id === source.id)!
    .cards.find((c) => c.id === card.id)!;
  assert.deepEqual(remaining.copies![0]!.tags, []);
  assert.deepEqual(
    remaining.copies![1]!.tags.map((t) => t.id),
    [tag.id],
  );
  await patch({ targetBinderId: target.id });
  const moved = useDemoStore
    .getState()
    .binders.find((b) => b.id === target.id)!;
  assert.equal(moved.cards.length, 2);
  assert.equal(
    moved.cards.find((c) => c.tcg === "pokemon")?.cardData?.baseExternalId,
    "review-base",
  );
});

test("wishlist removals survive repeated sync batches and explicit adds restore them", async () => {
  useDemoStore.getState().init();
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await handleDemoRequest(method, path, body);
    assert.ok(response.status < 300);
    return response.status === 204 ? null : response.json();
  };
  const list = await request("POST", "/wishlists", {
    name: "Exclusion regression",
  });
  const card = {
    tcg: "pokemon",
    externalId: "exclusion-raichu",
    name: "Dark Raichu",
  };
  const added = await request("POST", `/wishlists/${list.id}/cards`, card);
  await request("DELETE", `/wishlists/${list.id}/cards/${added.id}`);
  for (let i = 0; i < 2; i++) {
    const synced = await request("POST", `/wishlists/${list.id}/cards/batch`, {
      cards: [card],
    });
    assert.equal(synced.cards.length, 0);
    assert.deepEqual(synced.excludedCardKeys, ["pokemon:exclusion-raichu"]);
  }
  await request("POST", `/wishlists/${list.id}/cards`, card);
  const restored = await request("GET", `/wishlists/${list.id}`);
  assert.equal(restored.cards.length, 1);
  assert.deepEqual(restored.excludedCardKeys, []);
});

test("demo scanner prices label sample values and never borrow another game's or finish's quote", async () => {
  const response = await handleDemoRequest("POST", "/prices/tracked", {
    items: [
      { tcg: "pokemon", externalId: "pkm-001" },
      { tcg: "pokemon", externalId: "pkm-001", finishCode: "holo" },
      { tcg: "magic", externalId: "pkm-001" },
    ],
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(typeof result.prices[0].price, "number");
  assert.equal(result.prices[0].source, "Demo sample (not live)");
  assert.equal(result.prices[0].updatedAt, undefined);
  assert.equal(result.prices[1].price, undefined);
  assert.equal(result.prices[2].price, undefined);
});

test("demo inventory keeps unlabeled legacy costs in UNKNOWN and excludes them from its USD scalar", async () => {
  useDemoStore.getState().init();
  const binder = useDemoStore.getState().binders[0]!;
  const before = await (
    await handleDemoRequest("GET", "/finance/realized-performance")
  ).json();
  const saved = await handleDemoRequest(
    "POST",
    `/collections/${binder.id}/cards`,
    {
      cardId: "unknown-currency-copy",
      quantity: 1,
      acquisitionPrice: 100,
      cardData: {
        externalId: "unknown-currency-copy",
        tcg: "pokemon",
        name: "Legacy amount without currency",
      },
    },
  );
  assert.equal(saved.status, 200);
  const after = await (
    await handleDemoRequest("GET", "/finance/realized-performance")
  ).json();
  const unknown = (value: {
    inventoryCostsByCurrency: Array<{ currency: string; cost: number }>;
  }) =>
    value.inventoryCostsByCurrency.find((row) => row.currency === "UNKNOWN")
      ?.cost ?? 0;
  assert.equal(after.inventoryCost, before.inventoryCost);
  assert.equal(unknown(after) - unknown(before), 100);
});

test("wishlist color and name persist through creation, patch and a new read", async () => {
  useDemoStore.getState().init();
  const created = await (
    await handleDemoRequest("POST", "/wishlists", {
      name: "First",
      colorHex: "AA9977",
    })
  ).json();
  assert.equal(created.colorHex, "AA9977");
  const path = "/wishlists/" + encodeURIComponent(created.id);
  assert.equal(
    (await handleDemoRequest("PATCH", path, { name: "" })).status,
    400,
  );
  assert.equal(
    (await handleDemoRequest("PATCH", path, { name: "Renamed" })).status,
    200,
  );
  assert.equal(
    (await (await handleDemoRequest("GET", path)).json()).name,
    "Renamed",
  );
});

test("random discover draws distinct sample cards for the requested game", async () => {
  const response = await handleDemoRequest(
    "GET",
    "/cards/discover?count=6&tcg=pokemon",
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    cards: Array<{ id: string; tcg: string; name: string }>;
    total: number;
  };
  assert.equal(body.cards.length, 6);
  assert.equal(body.total, 6);
  assert.ok(body.cards.every((card) => card.tcg === "pokemon" && card.name));
  assert.equal(new Set(body.cards.map((card) => card.id)).size, 6);

  const all = await handleDemoRequest("GET", "/cards/discover?count=3");
  assert.equal(((await all.json()) as { cards: unknown[] }).cards.length, 3);

  // A game outside the sample set is an empty hand, not a failure.
  const none = await handleDemoRequest(
    "GET",
    "/cards/discover?count=6&tcg=lorcana",
  );
  assert.equal(none.status, 200);
  assert.deepEqual(await none.json(), { cards: [], total: 0 });

  const invalid = await handleDemoRequest("GET", "/cards/discover?count=99");
  assert.equal(invalid.status, 400);
});

test("card quotes offer the sample price only for an unspecified printing", async () => {
  const discovered = await handleDemoRequest(
    "GET",
    "/cards/discover?count=1&tcg=magic",
  );
  const [card] = ((await discovered.json()) as {
    cards: Array<{ id: string; tcg: string }>;
  }).cards;
  assert.ok(card);

  const plain = await handleDemoRequest(
    "GET",
    `/prices/${card.tcg}/${encodeURIComponent(card.id)}?source=automatic&compare=true`,
  );
  assert.equal(plain.status, 200);
  const quotes = (await plain.json()) as Array<{
    source: string;
    price: number;
    currency: string;
  }>;
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].source, "Demo sample (not live)");
  assert.equal(quotes[0].currency, "USD");
  assert.ok(quotes[0].price > 0);

  // A named finish has no sample quote, and an unknown card has none either:
  // both are an empty list the UI words as "No provider quotes available."
  for (const path of [
    `/prices/${card.tcg}/${encodeURIComponent(card.id)}?finish=foil&source=automatic&compare=true`,
    "/prices/pokemon/not-a-demo-card?source=automatic&compare=true",
  ]) {
    const response = await handleDemoRequest("GET", path);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  }
});
