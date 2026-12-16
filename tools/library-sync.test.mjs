// Exercise both client transports against the actual Express subscription and
// auth middleware, using only loopback fixture data and a local session stub.
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import express from "express";
import {
  openClient,
  nativeTransport,
  serverLibrary,
} from "@tcg/client-runtime";

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

async function until(check) {
  for (let i = 0; i < 120 && !check(); i++) await sleep(50);
  assert.ok(check(), "The peer did not receive the expected library state");
}

test("web and native share library changes only for the same account", async (t) => {
  const sessions = express();
  sessions.get("/api/auth/get-session", (req, res) => {
    const id = {
      "Bearer web": "same",
      "Bearer phone": "same",
      "Bearer other": "other",
    }[req.get("authorization")];
    res.json(id ? { user: { id, email: id + "@example.test" } } : {});
  });
  Object.assign(process.env, {
    NODE_ENV: "test",
    BACKEND_MODE: "convex",
    SINGLE_USER_MODE: "false",
    CONVEX_HTTP_ORIGIN: await listen(t, sessions),
  });
  const { registerLibraryChanges } =
    await import("../apps/server/src/api/routes/library-changes.ts");
  const { requireAuth } = await import("../apps/server/src/api/middleware/auth.ts");
  const app = express();
  app.use(express.json());
  registerLibraryChanges(app);
  app.use(requireAuth);
  const names = { same: "Test", other: "Separate" };
  let mutations = 0;
  app.get("/collections", (req, res) =>
    res.json([{ id: "b", name: names[req.user.id], cards: [] }]),
  );
  app.get("/wishlists", (_req, res) => res.json([]));
  app.get("/users/me/preferences", (_req, res) =>
    res.json({ showPricing: false, showCardNumbers: true }),
  );
  app.patch("/collections/b", (req, res) => {
    mutations++;
    names[req.user.id] = req.body.name;
    res.json({ id: "b", name: req.body.name, cards: [] });
  });
  const baseUrl = await listen(t, app);
  const mobile = (token) =>
    openClient(serverLibrary(nativeTransport(baseUrl, token), token));
  const phone = mobile("phone");
  const web = openClient(serverLibrary({ baseUrl, request: fetch }, "web"));
  const other = mobile("other");
  const clients = [phone, web, other];
  const name = (client) => client.state.read().value?.binders[0].name;
  const rename = (name) => ({ type: "rename", kind: "binders", id: "b", name });
  t.after(() => Promise.all(clients.map((client) => client.close())));
  for (const client of clients) client.state.subscribe(() => {});
  await until(() =>
    clients.every((client) => client.state.read().phase === "ready"),
  );
  const isolated = other.state.read();
  await web.change(rename("from web"));
  await until(() => name(phone) === "from web");
  await phone.change(rename("from phone"));
  await until(() => name(web) === "from phone");
  phone.state.setActive(false);
  await web.change(rename("while suspended"));
  await until(() => name(web) === "while suspended");
  assert.equal(name(phone), "from phone");
  phone.state.setActive(true);
  await until(() => name(phone) === "while suspended");
  assert.equal(other.state.read(), isolated);
  assert.equal(mutations, 3);
});
