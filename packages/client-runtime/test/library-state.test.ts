import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import * as Effect from "effect/Effect";
import {
  attempt,
  openClient,
  type LibraryService,
  type Snapshot,
} from "../src/library";
import { serverLibrary } from "../src/remote";
import { nativeTransport } from "../src/transport";

const library = (name: string): Snapshot => ({
  binders: [{ id: "b", name, cards: [] }],
  wishlists: [],
  preferences: { showPricing: true, showCardNumbers: true },
});
function service(partial: Partial<LibraryService>): LibraryService {
  return {
    load: Effect.succeed(library("A")),
    change: () => Effect.void,
    search: () => Effect.succeed([]),
    ...partial,
  };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 250 && !check(); i++) await delay(10);
  assert.ok(check(), "Expected library state was not reached");
}

test("one supervisor per client, refresh coalescing, foreground resume and disposal", async (t) => {
  let loads = 0;
  const waits: AbortSignal[] = [];
  const client = openClient(
    service({
      load: Effect.sync(() => library(String(++loads))),
      watch: (since) =>
        !since
          ? Effect.succeed("a")
          : attempt((signal) => {
              waits.push(signal);
              return new Promise<string>(() => {});
            }),
    }),
    { active: false },
  );
  t.after(() => client.close());
  const a = client.state.subscribe(() => {});
  const b = client.state.subscribe(() => {});
  await delay(10);
  assert.equal(loads, 0);
  client.state.setActive(true);
  await until(() => waits.length === 1);
  assert.equal(loads, 1);
  a();
  assert.equal(waits[0].aborted, false);
  client.state.refresh();
  client.state.refresh();
  await until(() => waits.length === 2);
  assert.equal(waits[0].aborted, true);
  assert.equal(loads, 2);
  client.state.setActive(false);
  await until(() => waits[1].aborted);
  client.state.refresh();
  assert.equal(loads, 2);
  client.state.setActive(true);
  await until(() => waits.length === 3);
  assert.equal(loads, 3);
  b();
  await until(() => waits[2].aborted);
  await client.close();
  assert.equal(client.state.read().value, undefined);
});

test("a confirmed write interrupts an older read, and a late response cannot replace the commit", async (t) => {
  let loads = 0,
    writes = 0;
  const old = Promise.withResolvers<Snapshot>();
  const client = openClient(
    service({
      load: attempt(async () =>
        ++loads === 1 ? old.promise : library("committed"),
      ),
      change: () =>
        Effect.sync(() => {
          writes++;
        }),
    }),
  );
  t.after(() => client.close());
  client.state.subscribe(() => {});
  await until(() => loads === 1);
  await client.change({
    type: "rename",
    kind: "binders",
    id: "b",
    name: "committed",
  });
  await until(() => client.state.read().phase === "ready");
  old.resolve(library("late"));
  await delay(20);
  assert.deepEqual(client.state.read().value, library("committed"));
  assert.equal(writes, 1);
});

test("failed refresh keeps data and cursor together, then recovers without retrying commands", async (t) => {
  let loads = 0,
    writes = 0;
  const client = openClient(
    service({
      watch: (since) =>
        since ? Effect.never : Effect.succeed(loads ? "b" : "a"),
      load: attempt(async () => {
        if (++loads === 2) throw new Error("Network unavailable");
        return library(String(loads));
      }),
      change: () =>
        attempt(async () => {
          writes++;
          throw new Error("Dropped response");
        }),
    }),
  );
  t.after(() => client.close());
  client.state.subscribe(() => {});
  await until(() => client.state.read().phase === "ready");
  await assert.rejects(
    client.change({
      type: "removeCopy",
      kind: "binders",
      id: "b",
      copyId: "c",
    }),
  );
  client.state.refresh();
  await until(() => client.state.read().phase === "stale");
  assert.deepEqual(client.state.read().value, library("1"));
  assert.equal(client.state.read().cursor, "a");
  await until(() => client.state.read().cursor === "b");
  assert.deepEqual(client.state.read().value, library("3"));
  assert.equal(writes, 1);
});

test("server cursor changes during a read are observed, then auth loss erases the cache and stops retries", async (t) => {
  const one = "5d64510e-8e48-4370-b595-acf37c2b2457";
  const two = "9d845394-7032-4b79-a402-00110dc87691";
  let version = one,
    polls = 0;
  const token = "test";
  const revoke = Promise.withResolvers<Response>();
  const transport = nativeTransport(
    "https://example.test",
    token,
    async (input, init) => {
      const url = new URL(String(input));
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        "Bearer test",
      );
      if (url.pathname === "/users/me/library-changes") {
        polls++;
        const since = url.searchParams.get("since");
        if (since === two) return revoke.promise;
        return Response.json({ cursor: version });
      }
      if (url.pathname === "/collections") {
        const name = version;
        version = two;
        return Response.json(library(name).binders);
      }
      if (url.pathname === "/wishlists") return Response.json([]);
      return Response.json(library("").preferences);
    },
  );
  const client = openClient(serverLibrary(transport, token));
  t.after(() => client.close());
  client.state.subscribe(() => {});
  await until(() => client.state.read().value?.binders[0].name === two);
  assert.equal(client.state.read().cursor, two);
  revoke.resolve(new Response(null, { status: 401 }));
  await until(() => client.state.read().phase === "unauthorized");
  assert.equal(client.state.read().value, undefined);
  const stopped = polls;
  client.state.setActive(false);
  client.state.setActive(true);
  client.state.refresh();
  await delay(40);
  assert.equal(polls, stopped);
});

test("unavailable feed falls back to snapshots and demo bypasses the feed entirely", async (t) => {
  let probes = 0;
  const adapter = service({
    watch: () =>
      attempt(async () => {
        probes++;
        throw new Error("not supported");
      }),
  });
  for (const demo of [false, true]) {
    const client = openClient(adapter, { demo });
    t.after(() => client.close());
    client.state.subscribe(() => {});
    await until(() => client.state.read().phase === "ready");
    assert.equal(probes, 1);
    assert.deepEqual(client.state.read().value, library("A"));
  }
});
