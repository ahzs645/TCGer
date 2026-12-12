import assert from "node:assert/strict";
import { test } from "node:test";
import {
  connectAppleLibrary,
  parseLibraryLink,
  type AppleBridge,
} from "../src/device";
import { openClient } from "../src/library";
import { serverLibrary, signUp } from "../src/remote";
import { nativeTransport } from "../src/transport";

const base = "https://example.test/api";
const printing = { tcg: "magic", name: "Example", id: "print" };
const snapshot = {
  binders: [
    {
      id: "binder",
      name: "Binder",
      cards: [
        {
          ...printing,
          id: "item",
          externalId: "print",
          cardId: "card",
          copies: [{ id: "copy", language: "ja" }],
          quantity: 1,
        },
      ],
    },
  ],
  wishlists: [
    {
      id: "wish",
      name: "List",
      cards: [
        {
          ...printing,
          id: "want",
          externalId: "print",
          desiredQuantity: 3,
          ownedQuantity: 1,
        },
      ],
    },
  ],
  preferences: { showPricing: false, showCardNumbers: true },
};
function nativeMock(responses: Record<string, string> = {}) {
  const calls: Array<{ action: string; payload: Record<string, unknown> }> = [];
  const bridge: AppleBridge = {
    async invoke(action, body) {
      calls.push({ action, payload: JSON.parse(body) });
      return (
        responses[action] ??
        (action === "open"
          ? "id"
          : action === "load"
            ? JSON.stringify(snapshot)
            : "done")
      );
    },
  };
  return { calls, bridge };
}

test("native edits target the same copy IDs and refresh directly from the owner", async () => {
  const { calls, bridge } = nativeMock({ search: JSON.stringify([printing]) });
  const owner = await connectAppleLibrary(bridge, true);
  const client = openClient(owner.service);
  try {
    const data = await client.load();
    assert.equal(data.binders[0].cards[0].card.id, "print");
    assert.equal(data.binders[0].cards[0].copies?.[0].id, "copy");
    assert.equal(data.wishlists[0].cards[0].quantity, 3);
    assert.equal(data.wishlists[0].cards[0].owned, 1);
    assert.deepEqual(await client.search(" Example ", "magic"), [printing]);
    await client.change({ type: "removeWish", id: "wish", itemId: "want" });
    assert.deepEqual(calls.at(-1)?.payload.change, {
      type: "removeWish",
      id: "wish",
      itemId: "want",
      kind: "wishlists",
    });
    await client.apple!.lock(false);
    assert.equal(await client.apple!.present("scanner"), "done");
    assert.deepEqual(
      calls.map((c) => c.action),
      ["open", "load", "search", "change", "lock", "present"],
    );
    assert.deepEqual(calls[0].payload, { locked: true });
    assert.ok(calls.slice(1).every((c) => c.payload.session === "id"));
  } finally {
    await client.close();
    await owner.close();
  }
});
test("native simulation history stays separate from inventory and malformed data fails closed", async () => {
  const history = {
    sessions: [
      {
        id: "pack",
        openedAt: "2026-01-01",
        packLabel: "Booster",
        packs: [[{ name: "Pull" }]],
      },
    ],
    favorites: [printing],
  };
  const { bridge, calls } = nativeMock({
    simulations: JSON.stringify(history),
    load: JSON.stringify({ ...snapshot, preferences: {} }),
  });
  const owner = await connectAppleLibrary(bridge, false);
  const client = openClient(owner.service);
  try {
    assert.deepEqual(await client.apple!.simulations!(), history);
    await assert.rejects(client.load(), /display preferences/);
    assert.equal(
      calls.some((c) => c.action === "change"),
      false,
    );
  } finally {
    await owner.close();
    await client.close();
  }
});
test("closing a library rejects a pending native reply and never sends stale mutations", async () => {
  let finish!: (value: string) => void;
  const response = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const { bridge, calls } = nativeMock();
  const owner = await connectAppleLibrary(
    {
      invoke: (action, body) =>
        action === "load" ? response : bridge.invoke(action, body),
    },
    false,
  );
  const client = openClient(owner.service);
  try {
    const reading = client.load();
    await new Promise((resolve) => setImmediate(resolve));
    await owner.close();
    finish(JSON.stringify(snapshot));
    await assert.rejects(reading, /closed/);
    await assert.rejects(
      client.change({
        type: "removeCopy",
        kind: "binders",
        copyId: "copy",
        id: "binder",
      }),
      /closed/,
    );
    await owner.close();
    assert.deepEqual(
      calls.map((c) => c.action),
      ["open", "close"],
    );
  } finally {
    await client.close();
  }
});
test("server tools share the authenticated connection without leaking it into subsequent messages", async () => {
  const transport = nativeTransport(base, "secret", async () =>
    Response.json([]),
  );
  const { bridge, calls } = nativeMock({ present: "closed" });
  const owner = await connectAppleLibrary(bridge, false, {
    baseUrl: base,
    token: "secret",
    service: serverLibrary(transport, "secret"),
  });
  const client = openClient(owner.service);
  try {
    assert.equal(client.backup, undefined);
    assert.equal(client.apple?.simulations, undefined);
    await client.apple!.widgets();
    assert.equal(await client.apple!.present("profile"), "closed");
    assert.equal(calls[0].payload.token, "secret");
    assert.ok(calls.slice(1).every((c) => !("token" in c.payload)));
  } finally {
    transport.close();
    await client.close();
    await owner.close();
  }
});
test("preview links accept only known navigation and cannot change the server", () => {
  for (const raw of [
    "https://example.test/scan",
    "tcger://binder/1",
    "tcger-preview://user@binder/1",
    "tcger-preview://binder/..",
    "tcger-preview://binder/one/two",
    "tcger-preview://packs?token=secret",
    "tcger-preview://search?server=https://example.test",
    "tcger-preview://delete",
    "tcger-preview://scan#token",
  ])
    assert.equal(parseLibraryLink(raw), undefined, raw);
  assert.equal(
    parseLibraryLink("tcger-preview://search?q=Black%20Lotus")?.query,
    "Black Lotus",
  );
  assert.equal(
    parseLibraryLink("tcger-preview://wishlist/list-1")?.id,
    "list-1",
  );
  assert.equal(
    parseLibraryLink("tcger-preview://scan?game=pokemon")?.route,
    "scan",
  );
});
test("registration, password change and deletion use the configured origin and omit old cookies", async () => {
  const token = await signUp(
    base,
    " alice ",
    " alice@example.test ",
    "password",
    undefined,
    async (url, init) => {
      assert.equal(url, base + "/auth/sign-up/email");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        name: "alice",
        username: "alice",
        email: "alice@example.test",
        password: "password",
      });
      assert.equal(init?.credentials, "omit");
      return Response.json({ token: "new", user: { id: "u" } });
    },
  );
  const methods: string[] = [];
  const transport = nativeTransport(base, token, async (url, init) => {
    methods.push(String(init?.method));
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Origin"), "https://example.test");
    assert.equal(headers.get("Authorization"), "Bearer new");
    assert.equal(init?.credentials, "omit");
    if (init?.method === "DELETE") {
      assert.equal(url, base + "/users/me");
      assert.deepEqual(JSON.parse(String(init.body)), { password: "changed1" });
    }
    return Response.json({ user: { id: "u" } });
  });
  const client = openClient(serverLibrary(transport, token));
  try {
    await client.remote!.account({
      type: "password",
      data: { currentPassword: "password", newPassword: "changed1" },
    });
    await client.remote!.account({ type: "delete", password: "changed1" });
    assert.deepEqual(methods, ["POST", "DELETE"]);
  } finally {
    await client.close();
  }
});
test("deck checkout and check-in preserve the server's refile allocation", async () => {
  const calls: string[] = [];
  const allocation = {
    id: "a",
    deckCardId: "dc",
    quantity: 1,
    collectionEntryId: "item",
    containerId: "box",
    slotIndex: 0,
  };
  const transport = nativeTransport(base, "key", async (url, init) => {
    calls.push(String(url));
    if (!init?.method) return Response.json(null);
    return Response.json({
      deckId: "one",
      status: String(url).endsWith("/checkin") ? "checked_in" : "checked_out",
      allocations: [allocation],
    });
  });
  const client = openClient(serverLibrary(transport, "key"));
  try {
    assert.equal(await client.remote!.activeCheckout("one"), null);
    assert.equal(
      (await client.remote!.checkout("one", { type: "checkout", note: "Deck" }))
        .status,
      "checked_out",
    );
    const returned = await client.remote!.checkout("one", { type: "checkin" });
    assert.equal(returned.status, "checked_in");
    assert.deepEqual(returned.allocations, [allocation]);
    assert.deepEqual(
      calls,
      ["checkout", "checkout", "checkin"].map(
        (action) => base + "/decks/one/" + action,
      ),
    );
  } finally {
    await client.close();
  }
});
test("photo scan sends the selected engine and set hint without opting into debug capture", async () => {
  const transport = nativeTransport(base, "key", async (url, init) => {
    assert.equal(url, base + "/cards/scan?tcg=pokemon");
    const form = init?.body as FormData;
    assert.equal(form.get("scanEngine"), "embedding");
    assert.equal(form.get("setCodeHint"), "SV");
    assert.equal(form.has("saveDebugCapture"), false);
    return Response.json({ candidates: [] });
  });
  const client = openClient(serverLibrary(transport, "key"));
  try {
    assert.deepEqual(
      await client.remote!.scan(
        new File(["image"], "test.jpg"),
        "pokemon",
        undefined,
        { scanEngine: "embedding", setCodeHint: " SV " },
      ),
      [],
    );
  } finally {
    await client.close();
  }
});

test("data tools are bound to the active native owner without presenting a Swift screen", async () => {
  const { calls, bridge } = nativeMock({
    tool: JSON.stringify({
      cards: [printing],
      confidence: 0.9,
      diagnostics: {},
    }),
  });
  const owner = await connectAppleLibrary(bridge, false);
  const client = openClient(owner.service);
  try {
    const options = { game: "magic", uri: "file:///cache/input.jpg" };
    const result = await client.apple!.invoke("recognize", options);
    assert.equal(result.cards[0].id, printing.id);
    assert.deepEqual(calls.at(-1), {
      action: "tool",
      payload: {
        session: "id",
        route: "recognize",
        parameters: JSON.stringify(options),
      },
    });
    assert.ok(!calls.some((c) => c.action === "present"));
  } finally {
    await client.close();
    await owner.close();
  }
});
