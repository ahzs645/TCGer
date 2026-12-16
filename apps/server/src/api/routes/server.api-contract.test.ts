import { registerLibraryChanges } from "./library-changes";
import express from "express";
import type { Server } from "node:http";
import { afterEach, expect, test, vi } from "vitest";
import contracts from "../../../../../mobile-parity/api-contracts/interactions.json";
import { assertResponse } from "../../../../../tools/api-contracts/match.mjs";

vi.mock("../../config/env", () => ({ env: { SINGLE_USER_MODE: false, BACKEND_MODE: "convex", TCGER_BRIDGE_SECRET: "contract-bridge-secret", CONVEX_HTTP_ORIGIN: "https://auth.contract.test" } }));
vi.mock("../../modules/collections/collections.service", () => ({ getUserBinders: vi.fn(), createBinder: vi.fn(), updateBinder: vi.fn(), deleteBinder: vi.fn(), addCardToBinder: vi.fn(), updateCardInBinder: vi.fn(), removeCardFromBinder: vi.fn(), removeCopyFromBinder: vi.fn() }));
vi.mock("../../modules/collections/export.service", () => ({}));
vi.mock("../../modules/collections/import.service", () => ({}));
vi.mock("../../modules/collections/collection-audit.service", () => ({}));
vi.mock("../../modules/collections/bulk-add.service", () => ({}));
vi.mock("../../modules/collections/binder-pages.service", () => ({}));
vi.mock("../../modules/pricing/collection-price-enrichment", () => ({ enrichCollectionCardPrice: vi.fn(async input => input) }));
vi.mock("../../modules/sealed/sealed.service", () => ({ createSealedOpening: vi.fn() }));
vi.mock("../../utils/upload", () => ({ uploadImages: { single: () => (_req: unknown, _res: unknown, next: () => void) => next(), array: () => (_req: unknown, _res: unknown, next: () => void) => next() } }));
vi.mock("../../modules/cards/cards.service", () => ({ searchAllCardsWithStatus: vi.fn() }));
vi.mock("../../modules/adapters/adapter-registry", () => ({ adapterRegistry: {} }));
vi.mock("../../modules/card-scan/card-geometry.service", async importOriginal => ({
  ...await importOriginal<typeof import("../../modules/card-scan/card-geometry.service")>(),
  cardGeometryService: { availability: vi.fn(), infer: vi.fn() },
}));
import { getUserBinders, createBinder, updateBinder, deleteBinder, addCardToBinder, updateCardInBinder, removeCardFromBinder, removeCopyFromBinder } from "../../modules/collections/collections.service";
import { searchAllCardsWithStatus } from "../../modules/cards/cards.service";
import { createSealedOpening } from "../../modules/sealed/sealed.service";
import { sealedRouter } from "./sealed.router";
import { convexCollectionsRouter } from "./collections.convex.router";
import { convexFinanceRouter } from "./finance.convex.router";
import { collectionsRouter } from "./collections.router";
import { backupsRouter } from "./backups.router";
import { cardsRouter } from "./cards.router";
import { errorHandler } from "../middleware/error-handler";
import { requireAuth } from "../middleware/auth";
import { cardGeometryRouter } from "./card-geometry.router";
import { cardGeometryService, CardGeometryServiceError } from "../../modules/card-scan/card-geometry.service";

let server: Server | undefined;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
  server = undefined;
});

for (const interaction of contracts.interactions as any[]) {
  test(`[api:${interaction.id}] express provider`, async () => {
    vi.mocked(cardGeometryService.availability).mockResolvedValue(interaction.response.body as never);
    vi.mocked(cardGeometryService.infer).mockImplementation(async () => {
      if (interaction.state === "geometry-unavailable") throw new CardGeometryServiceError(503, interaction.response.body.message);
      return interaction.response.body as never;
    });
    // Services are isolated here; Convex tests below verify real persistence.
    vi.mocked(getUserBinders).mockResolvedValue(interaction.response.body as never);
    vi.mocked(createBinder).mockImplementation(async (_user, input) => ({
      id: "generated-binder", ...input, cards: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }) as never);
    vi.mocked(searchAllCardsWithStatus).mockImplementation(async () => {
      if (interaction.state === "search-unavailable") throw Object.assign(new Error(interaction.response.body.message), { status: 503, code: "CARD_SEARCH_UNAVAILABLE", details: interaction.response.body.details });
      return { cards: interaction.response.body.cards ?? [], failedProviders: interaction.response.body.failedProviders ?? [] } as never;
    });

    vi.mocked(updateBinder).mockImplementation(async (_user, id, input) => {
      if (interaction.state === "foreign") throw new Error("Binder not found");
      return { ...contracts.interactions.find(item => item.id === "collections.create.success")!.response.body, ...input, id } as never;
    });
    vi.mocked(deleteBinder).mockImplementation(async () => { if (interaction.state === "foreign") throw new Error("Binder not found"); });
    vi.mocked(addCardToBinder).mockImplementation(async () => {
      if (interaction.state === "foreign") throw new Error("Binder not found");
      return interaction.response.body as never;
    });
    vi.mocked(updateCardInBinder).mockImplementation(async () => {
      if (interaction.state === "foreign-copy") throw new Error("Collection entry not found");
      return interaction.response.body as never;
    });
    vi.mocked(removeCardFromBinder).mockImplementation(async () => {
      if (interaction.state === "foreign-copy") throw new Error("Collection entry not found");
    });
    vi.mocked(removeCopyFromBinder).mockImplementation(async () => {
      if (interaction.state === "foreign-copy") throw new Error("Collection entry not found");
    });
    vi.mocked(createSealedOpening).mockImplementation(async () => {
      if (interaction.response.status === 404 || interaction.response.status === 409) {
        throw Object.assign(new Error(interaction.response.body.message), { status: interaction.response.status });
      }
      return interaction.response.body as never;
    });
    const transport = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL, options?: RequestInit) => {
      if (String(url).startsWith("https://auth.contract.test/")) {
        if (["commitIntake", "recordSale"].includes(interaction.operation) && new URL(url).pathname === interaction.request.path) {
          expect(options?.method).toBe(interaction.request.method);
          expect(new Headers(options?.headers).get("x-tcger-user-id")).toBe("contract-user");
          expect(new Headers(options?.headers).get("x-tcger-bridge-key")).toBe("contract-bridge-secret");
          expect(JSON.parse(options!.body as string)).toEqual(interaction.request.body);
          return Response.json(interaction.response.body, {status: interaction.response.status});
        }
        if (new URL(url).pathname === "/backups") {
          expect(options?.method).toBe("POST");
          expect(new Headers(options?.headers).get("x-tcger-user-id")).toBe("contract-user");
          expect(new Headers(options?.headers).get("x-tcger-bridge-key")).toBe("contract-bridge-secret");
          expect(JSON.parse(options!.body as string)).toEqual(interaction.request.body);
          return Response.json(interaction.response.body, {status: interaction.response.status});
        }
        expect(new URL(url).pathname).toBe("/api/auth/get-session");
        const valid = new Headers(options?.headers).get("authorization") === "Bearer contract-token";
        return Response.json(valid ? { user: { id: "contract-user", email: "contract@example.test" } } : {});
      }
      return transport(url, options);
    });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { (req as any).log = { error: vi.fn(), warn: vi.fn() }; next(); });
    registerLibraryChanges(app);
    app.use("/backups", backupsRouter);
    app.use("/collections", interaction.operation === "commitIntake" ? convexCollectionsRouter : collectionsRouter);
    app.use("/finance", convexFinanceRouter);
    app.use("/cards/scan/geometry", requireAuth, cardGeometryRouter);
    app.use("/cards", cardsRouter);
    app.use("/sealed", sealedRouter);
    app.use(errorHandler);
    await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server!.address() as { port: number };
    const url = new URL(interaction.request.path, `http://127.0.0.1:${address.port}`);
    for (const [key, value] of Object.entries(interaction.request.query ?? {})) url.searchParams.set(key, String(value));
    let body: BodyInit | undefined = interaction.request.body === undefined ? undefined : JSON.stringify(interaction.request.body);
    const headers = { ...interaction.request.headers };
    if (interaction.request.multipart) {
      const form = new FormData();
      const image = interaction.request.multipart.image;
      form.append("image", new Blob([Buffer.from(image.base64, "base64")], { type: image.contentType }), image.filename);
      body = form;
    } else if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      method: interaction.request.method,
      headers,
      body,
    });
    expect(response.status).toBe(interaction.response.status);
    if (response.status !== 204) expect(response.headers.get("content-type")).toContain("application/json");
    assertResponse(response.status === 204 ? null : await response.json(), interaction.response.body, interaction.response.matchers);
    if (interaction.response.status === 401 || interaction.response.status === 400) {
      expect(getUserBinders).not.toHaveBeenCalled();
      expect(createBinder).not.toHaveBeenCalled();
      expect(searchAllCardsWithStatus).not.toHaveBeenCalled();
      expect(addCardToBinder).not.toHaveBeenCalled();
      expect(updateCardInBinder).not.toHaveBeenCalled();
      expect(removeCardFromBinder).not.toHaveBeenCalled();
      expect(removeCopyFromBinder).not.toHaveBeenCalled();
      expect(createSealedOpening).not.toHaveBeenCalled();
      expect(cardGeometryService.availability).not.toHaveBeenCalled();
      expect(cardGeometryService.infer).not.toHaveBeenCalled();
    } else if (interaction.operation === "getCardGeometryAvailability") {
      expect(cardGeometryService.availability).toHaveBeenCalledOnce();
    } else if (interaction.operation === "refineCardGeometry") {
      expect(cardGeometryService.infer).toHaveBeenCalledWith(
        Buffer.from(interaction.request.multipart.image.base64, "base64"),
        "application/octet-stream", expect.any(AbortSignal),
      );
    } else if (interaction.operation === "createBinder") {
      expect(createBinder).toHaveBeenCalledWith("contract-user", expect.objectContaining(interaction.request.body));
    } else if (interaction.operation === "listBinders") {
      expect(getUserBinders).toHaveBeenCalledWith("contract-user");
    } else if (interaction.operation === "updateBinder") {
      expect(updateBinder).toHaveBeenCalledWith("contract-user", "contract-binder", interaction.request.body);
    } else if (interaction.operation === "deleteBinder") {
      expect(deleteBinder).toHaveBeenCalledWith("contract-user", "contract-binder", "move_to_unsorted");
    } else if (interaction.operation === "addCopy") {
      expect(addCardToBinder).toHaveBeenCalledWith("contract-user", "contract-binder", interaction.request.body);
    } else if (interaction.operation === "updateCopy") {
      expect(updateCardInBinder).toHaveBeenCalledWith("contract-user", "contract-binder", "contract-copy", interaction.request.body);
    } else if (interaction.operation === "removeCopy") {
      expect(removeCardFromBinder).toHaveBeenCalledWith("contract-user", "contract-binder", "contract-copy");
    } else if (interaction.operation === "deletePhysicalCopy") {
      expect(removeCopyFromBinder).toHaveBeenCalledWith("contract-user", "contract-binder", "contract-copy");
    } else if (interaction.operation === "openSealed") {
      expect(createSealedOpening).toHaveBeenCalledWith("contract-user", "contract-inventory", interaction.request.body);
    } else if (interaction.operation === "searchCards") {
      expect(searchAllCardsWithStatus).toHaveBeenCalledWith({ ...interaction.request.query, limit: 1000 });
    }
  });
}
