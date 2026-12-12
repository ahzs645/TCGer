import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertRequest,
  assertResponse,
} from "../../../tools/api-contracts/match.mjs";
import { makeApi } from "../src/api";
import { nativeTransport } from "../src/transport";

// Run the installed clients' fixtures through the preview transport too. These
// are Node boundary checks, independent from device execution evidence.
const { interactions } = JSON.parse(
  readFileSync(
    new URL(
      "../../../mobile-parity/api-contracts/interactions.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
for (const fixture of interactions) {
  test("React Native REST " + fixture.id, async () => {
    const sent: { url: string; init?: RequestInit }[] = [];
    const token = fixture.request.headers.Authorization.slice(7);
    const transport = nativeTransport(
      "https://contract.test",
      token,
      async (input, init) => {
        sent.push({ url: String(input), init });
        return new Response(
          fixture.response.status === 204
            ? null
            : JSON.stringify(fixture.response.body),
          { status: fixture.response.status },
        );
      },
    );
    const api = makeApi(transport);
    const binder = "contract-binder",
      copy = "contract-copy";
    const { body, query } = fixture.request;
    const operations: Record<string, () => Promise<unknown>> = {
      getLibraryChanges: () => api.libraryChanges.getLibraryChanges(token),
      getCardGeometryAvailability: () =>
        api.cardGeometry.availability({ token }),
      refineCardGeometry: () => {
        const { base64, contentType } = fixture.request.multipart.image;
        return api.cardGeometry.detect({
          token,
          image: new Blob([Buffer.from(base64, "base64")], {
            type: contentType,
          }),
        });
      },
      listBinders: () => api.collections.getCollections(token),
      createBinder: () => api.collections.createCollection(token, body),
      updateBinder: () => api.collections.updateCollection(token, binder, body),
      deleteBinder: () => api.collections.deleteCollection(token, binder),
      addCopy: () => api.collections.addCardToCollection(token, binder, body),
      updateCopy: () =>
        api.collections.updateCollectionCard(token, binder, copy, body),
      removeCopy: () =>
        api.collections.removeCardFromCollection(token, binder, copy),
      deletePhysicalCopy: () =>
        api.collections.removeCollectionCopy(token, binder, copy),
      commitIntake: () =>
        api.inventoryIntake.commitInventoryIntake(token, binder, body),
      recordSale: () => api.pricing.recordInventorySale(token, body),
      openSealed: () =>
        api.sealed.createSealedOpening(token, "contract-inventory", body),
      importBackup: () => api.backups.importServerBackup(token, body),
      searchCards: () =>
        api.cards.searchAllCards(token, {
          query: query.query,
          tcg: query.tcg,
          unique: "prints",
          limit: 1000,
        }),
    };
    const call = operations[fixture.operation];
    assert.ok(call);
    const search = fixture.operation === "searchCards";
    if (
      fixture.response.status >= 400 ||
      (search && fixture.response.body.failedProviders?.length)
    )
      await assert.rejects(call());
    else {
      const result = await call();
      if (
        ![
          "deleteBinder",
          "removeCopy",
          "deletePhysicalCopy",
          "addCopy",
        ].includes(fixture.operation)
      )
        assertResponse(
          result,
          search ? fixture.response.body.cards : fixture.response.body,
        );
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0].init?.credentials, "omit");
    await assertRequest(fixture, sent[0].url, sent[0].init);
    transport.close();
  });
}
