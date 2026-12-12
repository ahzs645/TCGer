import { connectedOperations, printingChoices } from "./operations";
import * as Effect from "effect/Effect";
import {
  checked,
  validSession,
  validBinders,
  validWishlists,
  validPreferences,
  validResults,
} from "./contracts";
import type { Card } from "@tcg/api-types";
import { makeApi, type Api } from "./api";
import { readCapabilities } from "./health";
import { attempt, type Change, type LibraryService } from "./library";
import { browse, performToolAction } from "./tools";
import {
  request,
  SessionExpiredError,
  type ApiTransport,
  type Fetch,
} from "./transport";

export function signUp(
  baseUrl: string,
  username: string,
  email: string,
  password: string,
  signal?: AbortSignal,
  send?: Fetch,
) {
  return authenticate(baseUrl, username, password, signal, send, email.trim());
}
export function signIn(
  baseUrl: string,
  username: string,
  password: string,
  signal?: AbortSignal,
  send?: Fetch,
) {
  return authenticate(baseUrl, username, password, signal, send);
}
function authenticate(
  baseUrl: string,
  username: string,
  password: string,
  signal?: AbortSignal,
  send?: Fetch,
  email?: string,
) {
  const registering = email !== undefined;
  return Effect.runPromise(
    attempt(async (cancel) => {
      const response = await request(
        baseUrl +
          (registering ? "/auth/sign-up/email" : "/auth/sign-in/username"),
        {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          signal: cancel,
          headers: {
            Origin: new URL(baseUrl).origin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            username: username.trim(),
            password,
            email,
            name: registering ? username.trim() : undefined,
          }),
        },
        send,
      );
      if (!response.ok)
        throw new Error(
          registering
            ? "Registration failed (" +
                response.status +
                "). Check registration access and account details."
            : response.status === 401
              ? "Incorrect username or password."
              : "Sign-in failed (" + response.status + ").",
        );
      const value: unknown = await response.json();
      if (!validSession(value))
        throw new Error("The server did not return a valid session.");
      return value.token;
    }).pipe(Effect.timeout("30 seconds")),
    { signal },
  );
}

async function commit(api: Api, token: string, change: Change) {
  switch (change.type) {
    case "preferences":
      await api.userPreferences.updateUserPreferences(change.values, token);
      break;
    case "create": {
      const input = { name: change.name, colorHex: change.colorHex };
      if (change.kind === "binders")
        await api.collections.createCollection(token, input);
      else await api.wishlists.createWishlist(token, input);
      break;
    }
    case "rename":
      if (change.kind === "binders")
        await api.collections.updateCollection(token, change.id, {
          name: change.name,
        });
      else
        await api.wishlists.updateWishlist(token, change.id, {
          name: change.name,
        });
      break;
    case "editCopy":
      await api.collections.updateCollectionCard(
        token,
        change.id,
        change.copyId,
        {
          scope: "copy",
          condition: change.condition || null,
          language: change.language || null,
          notes: change.notes || null,
          targetBinderId:
            change.targetId === change.id ? undefined : change.targetId,
        },
      );
      break;
    case "removeCopy":
      await api.collections.removeCollectionCopy(
        token,
        change.id,
        change.copyId,
      );
      break;
    case "removeWish":
      await api.wishlists.removeCardFromWishlist(
        token,
        change.id,
        change.itemId,
      );
      break;
    case "add": {
      const { id: externalId, ...printing } = change.card;
      if (change.kind === "binders") {
        await api.collections.addCardToCollection(token, change.id, {
          cardId: externalId,
          quantity: change.quantity,
          notes: change.notes,
          cardData: { ...printing, externalId },
        });
      } else {
        await api.wishlists.addCardToWishlist(token, change.id, {
          ...printing,
          externalId,
          desiredQuantity: change.quantity,
          notes: change.notes,
        });
      }
    }
  }
}

export function serverLibrary(
  transport: ApiTransport,
  token: string,
): LibraryService {
  function call<A>(
    op: (api: Api, signal: AbortSignal) => Promise<A>,
    sessionRead = false,
  ) {
    return attempt((signal) =>
      op(
        makeApi({
          baseUrl: transport.baseUrl,
          request: async (url, init) => {
            const response = await transport.request(url, {
              ...init,
              signal: init?.signal ?? signal,
            });
            if (
              sessionRead &&
              (response.status === 401 || response.status === 403)
            )
              throw new SessionExpiredError();
            return response;
          },
        }),
        signal,
      ),
    );
  }
  // Permission errors for unrelated actions should stay local to their forms.
  const read = <A>(op: (api: Api) => Promise<A>) => call(op, true);
  return {
    watch: (since) =>
      read(
        async (api) =>
          (await api.libraryChanges.getLibraryChanges(token, since)).cursor,
      ),
    load: Effect.all(
      {
        binders: read(async (api) =>
          projectBinders(await api.collections.getCollections(token)),
        ),
        wishlists: read(async (api) =>
          projectWishlists(await api.wishlists.getWishlists(token)),
        ),
        preferences: read(async (api) =>
          projectPreferences(
            await api.userPreferences.getUserPreferences(token),
          ),
        ),
      },
      { concurrency: 3 },
    ),
    change: (change) => call((api) => commit(api, token, change)),
    search: (query, tcg) =>
      call(async (api) =>
        checked(
          await api.cards.searchAllCards(token, {
            query,
            tcg,
            unique: "prints",
            limit: 1000,
          }),
          validResults,
          "search results",
        ),
      ),
    remote: {
      execute: (operation) =>
        call((api, signal) =>
          operation(connectedOperations(api, token, transport.baseUrl), signal),
        ),
      profile: call((api) => api.user.getUserProfile(token)),
      account: (command) =>
        call(async (api) => {
          switch (command.type) {
            case "update":
              await api.user.updateUserProfile(command.data, token);
              break;
            case "password": {
              const response = await api.user.changePassword(
                command.data,
                token,
              );
              if (response.success === false)
                throw new Error("Password change failed.");
              break;
            }
            case "delete":
              await api.user.deleteAccount(command.password, token);
              break;
          }
        }),
      activeCheckout: (id) =>
        call((api) => api.decks.getActiveDeckCheckout(token, id)),
      checkout: (id, command) =>
        call((api) =>
          command.type === "checkout"
            ? api.decks.checkoutDeck(token, id, command.note)
            : api.decks.checkinDeck(token, id),
        ),
      finances: Effect.all(
        {
          summary: call((api) =>
            api.pricing.getFinanceSummaryByCurrency(token),
          ),
          performance: call((api) => api.pricing.getRealizedPerformance(token)),
        },
        { concurrency: 2 },
      ),
      features: readCapabilities(transport),
      browse: (tool) => call((api) => browse(api, token, tool)),
      set: (game, code) =>
        call((api) => api.cards.getSetCards(token, game, code)),
      prints: (card) =>
        call(async (api) =>
          checked(
            (await api.cards.getPrints(card.tcg, card.id, token)).prints,
            validResults,
            "printings",
          ),
        ),
      scan: (file, game, options) =>
        call(async (api) => {
          const result = await api.scan.scanCardImageApi({
            file,
            token,
            tcg: game,
            scanEngine: options?.scanEngine,
            setCodeHint: options?.setCodeHint,
          });
          return checked(printingChoices(result), validResults, "scan results");
        }),
      perform: (action) => call((api) => performToolAction(api, token, action)),
      readActivity: call(async (api) => {
        await api.notifications.markAllNotificationsRead(token);
      }),
      follow: (slug) =>
        call(async (api) => {
          await api.guides.followCollectionGuide(token, slug);
        }),
    },
  };
}

export function projectBinders(
  value: Awaited<ReturnType<Api["collections"]["getCollections"]>>,
) {
  return checked(value, validBinders, "binders").map((b) => ({
    id: b.id,
    name: b.name,
    colorHex: b.colorHex,
    cards: b.cards.map(
      ({
        copies,
        quantity,
        price,
        notes,
        binderId,
        binderName,
        binderColorHex,
        cardId,
        externalId,
        id,
        ...metadata
      }) => ({
        id,
        quantity,
        price,
        notes,
        copies,
        card: { ...metadata, id: externalId ?? cardId },
      }),
    ),
  }));
}

export function projectWishlists(
  value: Awaited<ReturnType<Api["wishlists"]["getWishlists"]>>,
) {
  return checked(value, validWishlists, "wishlists").map((w) => ({
    id: w.id,
    name: w.name,
    colorHex: w.colorHex,
    cards: w.cards.map(
      ({
        id,
        externalId,
        desiredQuantity,
        ownedQuantity,
        notes,
        owned,
        missingQuantity,
        createdAt,
        ...metadata
      }) => ({
        id,
        quantity: desiredQuantity ?? 1,
        owned: ownedQuantity,
        notes,
        card: { ...metadata, id: externalId },
      }),
    ),
  }));
}

export function projectPreferences(
  value: Awaited<ReturnType<Api["userPreferences"]["getUserPreferences"]>>,
) {
  return checked(value, validPreferences, "display preferences");
}
