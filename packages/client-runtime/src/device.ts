import * as Schema from "effect/Schema";
import type { Card, PortableBackup } from "@tcg/api-types";
import {
  attempt,
  type LibraryService,
  type SimulationHistory,
} from "./library";
import { projectBinders, projectWishlists, projectPreferences } from "./remote";
import { checked, validResults } from "./contracts";

export interface AppleBridge {
  invoke(action: string, payload: string): Promise<string>;
}

// Only navigation is accepted. A URL cannot select a server, sign in, or write.
export function parseLibraryLink(raw: string) {
  if (
    raw.length > 2048 ||
    /\/\.\.?(?:[\/?]|$)/.test(raw) ||
    !/^tcger-preview:\/\/[a-z]+(?:\/[\w.:-]+)?\/?(?:\?[^#]*)?$/.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    const id = url.pathname.split("/")[1];
    const route = url.hostname;
    if (
      id &&
      (id === "." ||
        id === ".." ||
        (route !== "binder" && route !== "wishlist"))
    )
      return;
    if (
      ![
        "collections",
        "binder",
        "wishlist",
        "wishlists",
        "scan",
        "packs",
        "search",
        "home",
        "settings",
        "decks",
        "prices",
        "pokedex",
      ].includes(route)
    )
      return;
    const allowed =
      route === "scan" ? "game" : route === "search" ? "q" : undefined;
    for (const key of url.searchParams.keys()) if (key !== allowed) return;
    return {
      route,
      id,
      query: url.searchParams.get("q")?.trim() ?? "",
      url: raw,
    };
  } catch {
    return;
  }
}

const validHistory = Schema.is(
  Schema.Struct({
    sessions: Schema.Array(
      Schema.Struct({
        id: Schema.NonEmptyString,
        packLabel: Schema.String,
        openedAt: Schema.String,
        packs: Schema.Array(
          Schema.Array(Schema.Struct({ name: Schema.String })),
        ),
      }),
    ),
    favorites: Schema.Array(
      Schema.Struct({
        id: Schema.NonEmptyString,
        name: Schema.String,
        tcg: Schema.NonEmptyString,
      }),
    ),
  }),
);

// The token crosses the native boundary once. Subsequent calls carry only an
// opaque session ID. Both sides invalidate late responses during disconnect.
export async function connectAppleLibrary(
  bridge: AppleBridge,
  locked: boolean,
  server?: { baseUrl: string; token: string; service: LibraryService },
) {
  const session = await bridge.invoke(
    "open",
    JSON.stringify({ server: server?.baseUrl, token: server?.token, locked }),
  );
  if (!session) throw new Error("Could not open the iOS library.");
  let closed = false;
  function check() {
    if (closed) throw new Error("This library has closed.");
  }
  async function invoke(action: string, fields: object = {}) {
    check();
    const result = await bridge.invoke(
      action,
      JSON.stringify({ ...fields, session }),
    );
    check();
    return result;
  }
  const apple: NonNullable<LibraryService["apple"]> = {
    invoke: (name, parameters) =>
      attempt(async () =>
        JSON.parse(
          await invoke("tool", {
            route: name,
            parameters: JSON.stringify(parameters ?? {}),
          }),
        ),
      ),
    present: (route, url) =>
      attempt(async () => {
        if (route === "link" && !parseLibraryLink(url ?? ""))
          throw new Error("Invalid library link.");
        const result = await invoke("present", { route, url });
        if (result !== "closed" && result !== "done")
          throw new Error("Unexpected iOS screen result.");
        return result;
      }),
    simulations: server
      ? undefined
      : attempt(async () =>
          checked(
            JSON.parse(await invoke("simulations")) as SimulationHistory,
            validHistory,
            "pack history",
          ),
        ),
    widgets: attempt(async () => {
      await invoke("widgets");
    }),
    lock: (enabled) =>
      attempt(async () => {
        await invoke("lock", { locked: enabled });
      }),
  };
  const service: LibraryService = server
    ? { ...server.service, apple }
    : {
        apple,
        load: attempt(async () => {
          const data = JSON.parse(await invoke("load"));
          return {
            binders: projectBinders(data.binders),
            wishlists: projectWishlists(data.wishlists),
            preferences: projectPreferences(data.preferences),
          };
        }),
        change: (change) =>
          attempt(async () => {
            await invoke("change", {
              change:
                change.type === "removeWish"
                  ? { ...change, kind: "wishlists" }
                  : change,
            });
          }),
        search: (query, game) =>
          attempt(async () =>
            checked(
              JSON.parse(await invoke("search", { query, game })) as Card[],
              validResults,
              "catalog results",
            ),
          ),
        backup: {
          export: attempt(
            async () => JSON.parse(await invoke("export")) as PortableBackup,
          ),
          merge: (input) =>
            attempt(async () => {
              await invoke("merge", { backup: JSON.stringify(input) });
            }),
        },
      };
  return {
    service,
    async close() {
      if (closed) return;
      closed = true;
      await bridge.invoke("close", JSON.stringify({ session }));
    },
  };
}
