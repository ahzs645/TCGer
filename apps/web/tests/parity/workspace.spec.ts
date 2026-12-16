import { createHash } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  ParityControlIDs as id,
  ParityFeatureIDs as feature,
  parityScreenID,
} from "../../src/generated/parity.generated";

async function openWorkspace(page: Page) {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Enter Demo" }).click();
  await page.getByRole("link", { name: "Collection workspace" }).click();
  await expect(
    page.getByTestId(parityScreenID(feature.homeDashboard)),
  ).toBeVisible();
  await expect(page.getByText("Cards owned")).toBeVisible();
}

test("[home.dashboard] [collections.browse] [collections.create] [cards.search] [collections.copies] [collections.historyUndo] [cards.filteredSearch] add a printing and reopen the binder", async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByTestId(id.navCollections).click();
  await page.getByTestId(id.actionCollectionsCreate).click();
  await page.getByTestId(id.inputCollectionsName).fill("Shared binder");
  await page.getByTestId(id.actionCollectionsConfirmCreate).click();
  const binder = page.getByRole("button", {
    name: "Shared binder",
    exact: true,
  });
  await binder.click();
  await page.getByRole("button", { name: "Add cards" }).click();
  await page.getByLabel("Card name", { exact: true }).fill("Pikachu");
  await page.getByRole("button", { name: "Search cards" }).click();
  const printFilter = page.getByLabel("Filter printings");
  await printFilter.fill("VMAX");
  await expect(
    page.getByRole("button", { name: "Pikachu VMAX", exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pikachu", exact: true }),
  ).toHaveCount(0);
  await printFilter.fill("");
  await page
    .getByRole("button", { name: "Pikachu", exact: true })
    .first()
    .click();
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Add to binder" }).click();
  await expect(page.getByText("Card saved.")).toBeVisible();
  await page.reload();
  await page.getByTestId(id.navCollections).click();
  await expect(binder).toContainText("2 cards");
  await binder.click();
  const pikachu = page.getByRole("button", { name: "Pikachu", exact: true });
  await pikachu.click();
  await page.getByRole("button", { name: "Copy 2", exact: true }).click();
  await page.getByLabel("Copy notes").fill("Keep this copy");
  await page.getByRole("button", { name: "Save copy" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await pikachu.click();
  await expect(
    page.getByRole("button", { name: "Copy 2", exact: true }),
  ).toContainText("Keep this copy");
  await page.getByRole("button", { name: "Copy 1", exact: true }).click();
  await page.getByRole("button", { name: "Remove copy" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(pikachu).toContainText("× 1");
  await pikachu.click();
  await expect(
    page.getByRole("button", { name: "Copy 1", exact: true }),
  ).toContainText("Keep this copy");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Collection history" }).click();
  await expect(
    page.getByText("Removed one physical copy", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo change" }).click();
  await page.getByRole("button", { name: "Confirm undo" }).click();
  await expect(
    page.getByText("Undid: Removed one physical copy"),
  ).toBeVisible();
  await page.getByTestId(id.navCollections).click();
  await expect(binder).toContainText("2 cards");
  await binder.click();
  await pikachu.click();
  await expect(
    page.getByRole("button", { name: "Copy 2", exact: true }),
  ).toContainText("Keep this copy");
  const dashboard = page.getByRole("button", { name: "Return to dashboard" });
  // Compact navigation keeps the dashboard link under More.
  if (!(await dashboard.isVisible())) {
    await page.getByRole("button", { name: "More", exact: true }).click();
  }
  await dashboard.click();
  await expect(page).toHaveURL(/\/demo\/dashboard$/);
});

test("[wishlists.browse] [wishlists.create] [settings.browse] edit a wishlist and change preferences at phone width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page);
  await page.getByTestId(id.navWishlists).click();
  await page.getByTestId(id.actionWishlistsCreate).click();
  await page.getByTestId(id.inputWishlistsName).fill("Holiday list");
  await page.getByTestId(id.actionWishlistsConfirmCreate).click();
  await page.getByRole("button", { name: "Holiday list" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Wishlist name").fill("Holiday gifts");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(
    page.getByRole("heading", { name: "Holiday gifts" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId(id.navSettings).click();
  const pricing = page.getByLabel("Show pricing");
  await expect(pricing).toBeChecked();
  await pricing.click();
  await expect(pricing).not.toBeChecked();
  await page.getByTestId(id.navWishlists).click();
  await expect(
    page.getByRole("button", { name: "Holiday gifts" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("[sets.browse] [collections.manage] set and demo share links render with a request-bound layout", async ({
  request,
}) => {
  for (const route of [
    "/demo/sets/magic/MH2",
    "/sets/magic/MH2",
    "/demo/shared/preview-check",
  ]) {
    const response = await request.get(route);
    expect(response.status(), route).toBe(200);
  }
});

test("[pricing.gradingWorkspace] a missing grade price prevents an incomplete estimate", async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Grading calculator" }).click();
  await page.getByLabel("Raw value").fill("20");
  await page.getByLabel("Grading fee").fill("5");
  await page.getByLabel("Grade 9 price").fill("30");
  await page.getByLabel("Grade 9 population").fill("3");
  await page.getByLabel("Grade 10 population").fill("1");
  await expect(page.getByText("Enter prices and populations")).toBeVisible();
  await page.getByLabel("Grade 10 price").fill("50");
  await expect(page.getByText("Expected gain vs. raw 10.00")).toBeVisible();
  await page.getByLabel("Graded sale fee (%)").fill("101");
  await expect(page.getByText(/Check the amounts/)).toBeVisible();
});

async function moreTool(page: Page, name: string) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

test("[pokedex.browse] [collections.smartFolders] filter species and reopen a smart folder", async ({
  page,
}) => {
  await openWorkspace(page);
  await moreTool(page, "Pokédex");
  await expect(page.getByText(/of 1025 species owned/)).toBeVisible();
  await page.getByRole("button", { name: "Kanto", exact: true }).click();
  await expect(page.getByText(/of 151 species owned/)).toBeVisible();
  await page.getByLabel("Name or Pokédex number").fill("#025");
  await expect(page.getByText("#25 · Pikachu", { exact: true })).toBeVisible();
  await moreTool(page, "Smart folders");
  await page.getByLabel("Folder name").fill("Trade copies");
  await page.getByRole("button", { name: "Save filter" }).click();
  await moreTool(page, "Smart folders");
  await page.getByRole("button", { name: "Trade copies" }).click();
  await expect(page.getByLabel("Folder name")).toHaveValue("Trade copies");
});

test("[packOpening.browse] [packOpening.selectSet] [packOpening.possibleCards] [packOpening.oddsReference] [packOpening.mode.quick] [packOpening.count] [packOpening.results.grouped] [packOpening.simulationHistory] simulate five packs and reopen grouped results", async ({
  page,
}) => {
  await openWorkspace(page);
  await moreTool(page, "Pack studio");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Search sets").fill("base");
  await button("Base Set").click();
  await expect(page.getByText(/Pull odds ·/)).toBeVisible();
  await button("Possible pulls").click();
  await page.getByLabel("Find a card").fill("Charizard");
  await expect(page.getByText(/Charizard · #/).first()).toBeVisible();
  await button("Back to pack studio").click();
  await button("5 packs").click();
  await button("Quick open").click();
  await button("Simulate opening").click();
  await expect(page.getByText(/Best pull ·/)).toBeVisible();
  await expect(page.getByText(/Pack 5 ·/)).toBeVisible();
  await expect(page.getByText(/Inventory unchanged/)).toBeVisible();
  await button("Back to pack studio").click();
  await button("Simulation history").click();
  await button("Base Set × 5").click();
  await expect(page.getByText(/Pack 5 ·/)).toBeVisible();
});

test("[packOpening.selectVariant] [packOpening.mode.normal] [packOpening.animation.tear] [packOpening.orientation] [packOpening.reveal] [packOpening.results.inspect] tear a wrapper, flip a pull and save a favorite", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page);
  await moreTool(page, "Pack studio");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Ember").click();
  await page.getByLabel("Start face down").click();
  await button("Simulate opening").click();
  await expect(page.getByText("Ember", { exact: true })).toBeVisible();
  await button("Tear pack").click();
  await expect(page.getByText("Face down", { exact: true })).toBeVisible();
  await button("Flip card").click();
  await expect(page.getByText("Face down", { exact: true })).toHaveCount(0);
  await button("Next card").click();
  await expect(page.getByText(/Card 2 of/)).toBeVisible();
  await button("Show all").click();
  await page.getByRole("button").filter({ hasText: / · #/ }).first().click();
  await button("Zoom in").click();
  await expect(button("Zoom out")).toBeVisible();
  await button("Favorite pull").click();
  await expect(button("Favorite pull")).toBeDisabled();
});

test("[scanner.debug.developerAccess] [scanner.debug.testingInputs] unlock scanner practice and review a demo page", async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  const debug = page.getByRole("button", { name: "Scanner diagnostics" });
  await expect(debug).toHaveCount(0);
  for (let i = 0; i < 7; i++)
    await page.getByRole("button", { name: "Workspace v1" }).click();
  await debug.click();
  await page.getByLabel("Scanner testing").click();
  await page.getByRole("button", { name: "Demo page" }).click();
  await expect(page.getByRole("button", { name: /Slot \d/ })).toHaveCount(9);
  await page.getByRole("button", { name: /Slot 1 ·/ }).click();
  await expect(page.getByText("Reviewed ygo-001")).toBeVisible();
});

// Use an isolated test account with intercepted API calls. No live inventory or
// cameras are needed to exercise the review, persistence and retry controls.
async function connectedWorkspace(
  page: Page,
  respond: (path: string, body: Record<string, unknown>) => unknown,
  intercept?: (path: string, route: Route) => Promise<void> | undefined,
) {
  const user = {
    id: "test-user",
    username: "parity",
    email: "test@example.test",
    isAdmin: false,
    showCardNumbers: true,
    showPricing: true,
    enabledPokemon: true,
  };
  await page.addInitScript(
    (user) =>
      localStorage.setItem(
        "tcg-auth-store",
        JSON.stringify({
          state: {
            user,
            token: "workspace-test",
            isAuthenticated: true,
            setupRequired: false,
          },
          version: 0,
        }),
      ),
    user,
  );
  await page.route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (!["fetch", "xhr"].includes(r.resourceType()) || r.headers().rsc)
      return route.continue();
    const path = url.pathname.replace(/^\/api(?=\/)/, "");
    const intercepted = intercept?.(path, route);
    if (intercepted) return intercepted;
    const fixture: Record<string, unknown> = {
      "/auth/get-session": {
        session: {
          id: "test",
          userId: user.id,
          token: "workspace-test",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user,
      },
      "/setup/setup-required": { setupRequired: false },
      "/users/me": user,
      "/users/me/preferences": user,
      "/wishlists": [],
      "/health": {},
      "/collections": [
        {
          id: "book",
          name: "Practice",
          cards: [
            {
              id: "item",
              cardId: "sv1",
              name: "Pikachu",
              tcg: "pokemon",
              quantity: 2,
              copies: [
                { id: "copy-a", condition: "NM" },
                { id: "copy-b", condition: "LP" },
              ],
            },
          ],
        },
      ],
    };
    const body = r.headers()["content-type"]?.includes("application/json")
      ? r.postDataJSON()
      : {};
    const result = fixture[path] ?? respond(path, body);
    if (result === false)
      return route.fulfill({
        status: 503,
        json: { message: "Dropped response" },
      });
    return route.fulfill({ json: result ?? {} });
  });
  await page.goto("/workspace");
  await expect(page.getByText("Cards owned")).toBeVisible();
}
test("[inventory.sales] [intake.acquisitionCosts] allocate exact cents and retry a dropped sale with the same request", async ({
  page,
}) => {
  const sales: Record<string, unknown>[] = [];
  let cost: Record<string, unknown> = {};
  await connectedWorkspace(page, (path, body) => {
    if (path === "/finance/acquisition-cost-split") {
      cost = body;
      return {
        id: "cost",
        currency: "USD",
        totalCents: 1299,
        lines: [
          {
            collectionEntryId: "copy-a",
            amountCents: 1299,
            transactionId: "receipt-cost",
          },
        ],
      };
    }
    if (path === "/finance/sales") {
      sales.push(body);
      return sales.length === 1
        ? false
        : { ...body, transactionId: "receipt-sale", removedCopyIds: [] };
    }
  });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await moreTool(page, "Costs and sales");
  await click("Split equally");
  await page.getByLabel(/Pikachu · NM · copy-a/).click();
  await page.getByLabel("Total cost").fill("12.99");
  await click("Allocate cost");
  await click("Confirm Allocate cost");
  await expect(page.getByText(/receipt-cost/)).toBeVisible();
  expect(cost).toMatchObject({
    totalCents: 1299,
    mode: "equal",
    lines: [{ collectionEntryId: "copy-a" }],
  });
  await click("Sale");
  await page.getByLabel(/Pikachu · LP · copy-b/).click();
  await page.getByLabel("Gross sale amount").fill("18.75");
  await click("Record sale");
  await click("Confirm Record sale");
  await expect(page.getByText(/Unconfirmed sale/)).toBeVisible();
  await page.reload();
  await moreTool(page, "Costs and sales");
  await click("Retry pending receipt");
  await click("Confirm Retry pending receipt");
  await expect(page.getByText(/receipt-sale/)).toBeVisible();
  expect(sales).toHaveLength(2);
  expect(sales[0]).toEqual(sales[1]);
  expect(sales[0]).toMatchObject({
    collectionId: "book",
    copyIds: ["copy-b"],
    amount: 18.75,
    removeFromInventory: false,
  });
});
test("[scanner.capture.bulkPhoto] [scanner.results.sessionTray] [scanner.results.sessionReview] [scanner.results.addToBinder] select printings from two imports and commit a reviewed batch", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  let scans = 0;
  await connectedWorkspace(page, (path, body) => {
    if (path === "/cards/scan") {
      scans++;
      return {
        match: {
          externalId: "sv-" + scans,
          tcg: "pokemon",
          name: "Pikachu",
          confidence: 0.99,
          setCode: "SV",
        },
        candidates: [],
      };
    }
    if (path === "/collections/book/intake") {
      requests.push(body);
      return {
        operationId: body.operationId,
        entryIds: ["first", "second"],
        rows: (body.rows as { rowId: string }[]).map((row, i) => ({
          rowId: row.rowId,
          entryIds: [i ? "second" : "first"],
        })),
      };
    }
  });
  await moreTool(page, "Scan cards");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = 210;
    return canvas.toDataURL().split(",")[1];
  });
  const picker = page.waitForEvent("filechooser");
  await click("Import photos");
  await (
    await picker
  ).setFiles(
    ["front", "second"].map((name) => ({
      name: name + ".png",
      mimeType: "image/png",
      buffer: Buffer.from(data, "base64"),
    })),
  );
  await click("Pikachu");
  await click("Add selections to tray");
  await click("Next photo · 1 remaining");
  await click("Pikachu");
  await click("Add selections to tray");
  await expect(page.getByText(/2 of 2 selected/)).toBeVisible();
  await page.reload();
  await moreTool(page, "Scan cards");
  await expect(page.getByText(/2 of 2 selected/)).toBeVisible();
  expect(requests).toHaveLength(0);
  await click("Save reviewed cards");
  await click("Confirm Save reviewed cards");
  await expect(page.getByText(/0 of 0 selected/)).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    source: "scanner",
    rows: [
      { cardId: "sv-1", quantity: 1 },
      { cardId: "sv-2", quantity: 1 },
    ],
  });
});
test("[packOpening.save.collection] [packOpening.save.sealedLedger] link only reviewed physical cards to a sealed receipt", async ({
  page,
}) => {
  const commands: Record<string, unknown>[] = [];
  await connectedWorkspace(page, (path, body) => {
    if (path === "/sealed/inventory")
      return [{ id: "stock", quantity: 3, product: { name: "Booster" } }];
    if (path === "/collections/book/intake") {
      commands.push(body);
      return {
        operationId: body.operationId,
        entryIds: ["owned"],
        openingId: "pack-receipt",
        rows: [
          {
            rowId: (body.rows as { rowId: string }[])[0].rowId,
            entryIds: ["owned"],
          },
        ],
      };
    }
  });
  await moreTool(page, "Pack studio");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Base Set");
  await click("Record physical opening");
  await page.getByLabel("Find a card").fill("Charizard");
  await page.getByRole("button", { name: /Charizard · #/ }).click();
  await page.getByLabel("Decrement sealed inventory").click();
  await click("Booster × 3");
  await page.getByLabel("Units opened").fill("4");
  await expect(
    page.getByRole("button", { name: "Save reviewed cards" }),
  ).toBeDisabled();
  await page.getByLabel("Units opened").fill("1");
  await click("Save reviewed cards");
  expect(commands).toHaveLength(0);
  await click("Confirm Save reviewed cards");
  await expect(page.getByText(/pack-receipt/)).toBeVisible();
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({
    source: "physical-opening",
    sealedInventoryId: "stock",
    openedQuantity: 1,
    rows: [{ quantity: 1, cardData: { name: "Charizard" } }],
  });
});

test("[library.liveUpdates] a remote edit protects a draft, failed reads recover, and session loss clears private data", async ({
  page,
}) => {
  let cursor = "35c0383e-92ba-4584-b1c5-2c10ae13a6a9";
  let condition = "NM";
  let offline = false;
  let pending: Route | undefined;
  await connectedWorkspace(
    page,
    () => ({}),
    (path, route) => {
      if (path === "/users/me/library-changes") {
        const since = new URL(route.request().url()).searchParams.get("since");
        if (since === cursor) {
          pending = route;
          return Promise.resolve();
        }
        return route.fulfill({ json: { cursor } });
      }
      if (path === "/collections") {
        if (offline)
          return route.fulfill({
            status: 503,
            json: { message: "Service interrupted" },
          });
        return route.fulfill({
          json: [
            {
              id: "book",
              name: "Practice",
              cards: [
                {
                  id: "item",
                  cardId: "sv1",
                  name: "Pikachu",
                  tcg: "pokemon",
                  quantity: 1,
                  copies: [{ id: "copy-a", condition }],
                },
              ],
            },
          ],
        });
      }
    },
  );
  await page.getByTestId(id.navCollections).click();
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await page.getByRole("button", { name: "Pikachu", exact: true }).click();
  await page.getByRole("button", { name: "Copy 1", exact: true }).click();
  await page.getByLabel("Copy notes").fill("Unsent draft");
  await expect.poll(() => !!pending).toBe(true);
  cursor = "bbc3a97d-e486-4328-b305-6d235fe0185b";
  condition = "LP";
  await pending!.fulfill({ json: { cursor } });
  pending = undefined;
  await expect(
    page.getByText(/This copy or destination changed/),
  ).toBeVisible();
  await expect(page.getByLabel("Copy notes")).toHaveValue("Unsent draft");
  await expect(page.getByRole("button", { name: "Save copy" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const copy = page.getByRole("button", { name: "Copy 1", exact: true });
  await expect(copy).toContainText("LP");
  offline = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText(/Showing the last saved library/)).toBeVisible();
  await expect(copy).toContainText("LP");
  offline = false;
  condition = "MP";
  pending = undefined;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(copy).toContainText("MP");
  await expect.poll(() => !!pending).toBe(true);
  const revoked = pending as Route | undefined;
  await revoked!.fulfill({
    status: 401,
    json: { message: "Not authenticated" },
  });
  await expect(
    page.getByRole("button", { name: "Sign in again" }),
  ).toBeVisible();
  await expect(copy).toHaveCount(0);
  await expect(page.getByText("Pikachu", { exact: true })).toHaveCount(0);
});

test.describe("Scanner on a phone-sized screen", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 360;
        const stream = canvas.captureStream(5);
        canvas.getContext("2d")!.fillRect(0, 0, 240, 360);
        return stream;
      };
    });
  });
  test("[scanner.results.sessionTray] [scanner.results.addToBinder] retry only removes the original rows and preserves later selections on reload", async ({
    page,
  }) => {
    let count = 0;
    const requests: Record<string, unknown>[] = [];
    await connectedWorkspace(page, (path, body) => {
      if (path === "/cards/scan") {
        count++;
        return {
          match: {
            externalId: "sv" + count,
            tcg: "pokemon",
            name: "Sample " + count,
            confidence: 0.99,
            setCode: "SV",
          },
          candidates: [],
        };
      }
      if (path === "/collections/book/intake") {
        requests.push(body);
        if (requests.length === 1) return false;
        return {
          operationId: body.operationId,
          entryIds: ["copy1"],
          rows: (body.rows as { rowId: string }[]).map((r) => ({
            rowId: r.rowId,
            entryIds: ["copy1"],
          })),
        };
      }
    });
    await moreTool(page, "Scan cards");
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).tap();
    const picker = page.waitForEvent("filechooser");
    await click("Import photos");
    const file = process.cwd() + "/public/card-backs/pokemon.png";
    await (await picker).setFiles([file, file]);
    await click("Sample 1");
    await click("Add selections to tray");
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
    await click("Save reviewed cards");
    await click("Confirm Save reviewed cards");
    await expect(page.getByText(/Unconfirmed intake/)).toBeVisible();
    await click("Next photo · 1 remaining");
    await click("Sample 2");
    await click("Add selections to tray");
    await expect(page.getByText(/2 of 2 selected/)).toBeVisible();
    await click("Retry pending receipt");
    await click("Confirm Retry pending receipt");
    await expect(page.getByText(/Unconfirmed intake/)).toHaveCount(0);
    expect(requests[0]).toEqual(requests[1]);
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
    await page.reload();
    await moreTool(page, "Scan cards");
    await expect(page.getByText("Sample 2 · SV · en")).toBeVisible();
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
  });

  test("[scanner.results.sessionTray] [packOpening.save.collection] retrying scanner intake from Pack studio preserves the staged opening", async ({
    page,
  }) => {
    const requests: Record<string, unknown>[] = [];
    await connectedWorkspace(page, (path, body) => {
      if (path === "/cards/scan")
        return {
          match: {
            externalId: "sv-1",
            tcg: "pokemon",
            name: "Sample",
            setCode: "SV",
            confidence: 99,
          },
          candidates: [],
        };
      if (path !== "/collections/book/intake") return;
      requests.push(body);
      if (requests.length === 1) return false;
      return {
        operationId: body.operationId,
        entryIds: ["owned"],
        rows: [
          {
            rowId: (body.rows as { rowId: string }[])[0].rowId,
            entryIds: ["owned"],
          },
        ],
      };
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).tap();
    await moreTool(page, "Scan cards");
    const picker = page.waitForEvent("filechooser");
    await click("Import photos");
    await (await picker).setFiles(process.cwd() + "/public/pwa-192.png");
    await click("Sample");
    await click("Add selections to tray");
    await click("Save reviewed cards");
    await click("Confirm Save reviewed cards");
    await expect(page.getByText(/Unconfirmed intake/)).toBeVisible();
    await page.reload();
    await moreTool(page, "Pack studio");
    await click("Base Set");
    await click("Record physical opening");
    await page.getByLabel("Find a card").fill("Charizard");
    await page.getByRole("button", { name: /Charizard · #/ }).tap();
    await expect(page.getByText(/1 × Charizard/)).toBeVisible();
    await click("Retry pending receipt");
    await click("Confirm Retry pending receipt");
    await expect(page.getByText(/Unconfirmed intake/)).toHaveCount(0);
    expect(requests[0]).toEqual(requests[1]);
    await expect(page.getByText(/1 × Charizard/)).toBeVisible();
    await page.reload();
    await moreTool(page, "Scan cards");
    await expect(page.getByText(/0 of 0 selected/)).toBeVisible();
  });

  test("[scanner.capture.automatic] disabling automatic capture cancels the pending third frame", async ({
    page,
  }) => {
    let count = 0;
    let release!: () => void;
    const block = new Promise<void>((resolve) => {
      release = resolve;
    });
    await connectedWorkspace(
      page,
      () => ({}),
      (path, route) => {
        if (path !== "/cards/scan") return;
        return (async () => {
          count++;
          if (count === 3) await block;
          await route.fulfill({
            json: {
              match: {
                externalId: "sv1",
                tcg: "pokemon",
                name: "Sample",
                confidence: 0.95,
                setCode: "SV",
              },
              candidates: [],
            },
          });
        })();
      },
    );
    await moreTool(page, "Scan cards");
    await page.getByRole("button", { name: "Open camera", exact: true }).tap();
    await page.waitForFunction(
      () => !!document.querySelector("video")?.videoWidth,
    );
    const auto = page.getByLabel(/Automatic · require three matching frames/);
    await auto.tap();
    await expect.poll(() => count, { timeout: 15000 }).toBe(3);
    await auto.tap();
    await expect(auto).not.toBeChecked();
    release();
    await expect(
      page.getByRole("button", { name: "Capture", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText(/0 of 0 selected/)).toBeVisible();
  });

  test("[scanner.capture.automatic] [scanner.results.sessionTray] a single missed frame does not release a held card", async ({
    page,
  }) => {
    let count = 0,
      saves = 0;
    await connectedWorkspace(page, (path) => {
      if (path === "/collections/book/intake") saves++;
      if (path !== "/cards/scan") return {};
      count++;
      const match =
        count === 5
          ? null
          : {
              externalId: "same-card",
              tcg: "pokemon",
              name: "Same printing",
              setCode: "SV",
              confidence: 0.99,
            };
      return {
        match,
        candidates: [],
        meta: { catalogDecision: { accepted: !!match } },
      };
    });
    await moreTool(page, "Scan cards");
    await page.getByRole("button", { name: "Open camera", exact: true }).tap();
    await page.waitForFunction(
      () => !!document.querySelector("video")?.videoWidth,
    );
    await page.getByLabel(/Automatic · require three matching frames/).tap();
    const tray = page.getByText(/Session tray ·/);
    await expect
      .poll(() => count, { timeout: 12000, intervals: [100] })
      .toBeGreaterThanOrEqual(3);
    await expect(tray).toHaveText(/1 of 1 selected/);
    await expect
      .poll(() => count, { timeout: 15000, intervals: [100] })
      .toBeGreaterThanOrEqual(9);

    await page.getByRole("button", { name: "Close camera", exact: true }).tap();
    expect(saves).toBe(0);
    await expect(tray).toHaveText(/1 of 1 selected/, { timeout: 900 });
  });

  test("[scanner.engine.serverHash] [scanner.engine.serverEmbedding] show only server-supported games and engines", async ({
    page,
  }) => {
    await connectedWorkspace(
      page,
      () => ({}),
      (path, route) => {
        if (path === "/health")
          return route.fulfill({ json: { features: { scanEmbedding: true } } });
      },
    );
    await moreTool(page, "Scan cards");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Server embedding").tap();
    await expect(button("Lorcana")).toHaveCount(0);
    await button("Magic").tap();
    await expect(button("Server embedding")).toHaveCount(0);
    await expect(button("Server hash")).toBeVisible();
    await button("Yu-Gi-Oh!").tap();
    await expect(button("Server embedding")).toHaveCount(0);
    await button("Pokémon").tap();
    await expect(button("Server embedding")).toBeVisible();
  });
  test("[scanner.capture.bulkPhoto] [scanner.engine.serverHash] resume a 25-photo batch on the throttled image", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let requests = 0;
    await connectedWorkspace(
      page,
      () => ({}),
      (path, route) => {
        if (path !== "/cards/scan") return;
        if (++requests === 21)
          return route.fulfill({
            status: 429,
            headers: {
              "Retry-After": "1",
              "Access-Control-Expose-Headers": "Retry-After",
            },
            json: { error: "RATE_LIMITED" },
          });
        return route.fulfill({ json: { match: null, candidates: [] } });
      },
    );
    await moreTool(page, "Scan cards");
    await expect(
      page.getByRole("button", { name: "Server embedding", exact: true }),
    ).toHaveCount(0);
    const picker = page.waitForEvent("filechooser");
    await page
      .getByRole("button", { name: "Import photos", exact: true })
      .tap();
    const file = process.cwd() + "/public/pwa-192.png";
    await (await picker).setFiles(Array(25).fill(file));
    await expect
      .poll(() => requests, { timeout: 40_000, intervals: [100] })
      .toBe(21);
    await expect(page.getByText(/Retrying this image/)).toBeVisible();
    await expect(page.getByText("Review 25 imported photos.")).toBeVisible();
    expect(requests).toBe(26);
    await expect(
      page.getByRole("button", {
        name: "Next photo · 24 remaining",
        exact: true,
      }),
    ).toBeVisible();
  });
});

test.describe("local packages", () => {
  test.use({ serviceWorkers: "block" });
  test("[scanner.identify] [scanner.engine.localOnly] [scanner.results.cropCorrection] [scanner.results.collectorOcr] [scanner.model.arcface] [scanner.model.queryNormalization] [scanner.binderCorners] verify, restore and choose an offline Magic printing", async ({
    page,
  }) => {
    test.setTimeout(60000);
    // ONNX opset 13 ConstantOfShape([1,384], 1.0), with the actual encoder's
    // pixel_values input and embedding output. Run it with the shipped WASM.
    const model = Buffer.from(
      "CAg6nwEKPAoFc2hhcGUSCWVtYmVkZGluZyIPQ29uc3RhbnRPZlNoYXBlKhcKBXZhbHVlKgsKAQEQASIEAACAP6ABBBIEdGVzdCoRCgECEAc6AwGAA0IFc2hhcGVaKAoMcGl4ZWxfdmFsdWVzEhgKFggBEhIKAggBCgIIAwoDCOABCgMI4AFiHAoJZW1iZWRkaW5nEg8KDQgBEgkKAggBCgMIgANCAhAN",
      "base64",
    );
    const sha = (bytes: Buffer) =>
      createHash("sha256").update(bytes).digest("hex");
    const meta = {
      version: 1,
      tcg: "magic",
      model: "test",
      encoder: "arcface",
      total: 1,
      dimension: 384,
    };
    const modelUrl = "objects/" + sha(model) + ".onnx";
    const index = Buffer.from(
      JSON.stringify({
        ...meta,
        kind: "embedding-index",
        dtype: "fp32",
        scale: 127,
        modelUrl,
        vectors: Buffer.alloc(384, 1).toString("base64"),
        entries: [
          {
            externalId: "one",
            name: "Sample",
            setCode: "ONE",
            printings: [
              { externalId: "one", setCode: "ONE", collectorNumber: "23" },
              { externalId: "two", setCode: "TWO", collectorNumber: "42" },
            ],
          },
        ],
      }),
    );
    const file = "objects/" + sha(index) + ".json";
    const packages: string[] = [];
    let uploads = 0,
      corrupt = false,
      paused = true;
    let resume!: () => void;
    const hold = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await connectedWorkspace(
      page,
      () => {},
      (path, route) => {
        if (path === "/cards/scan") uploads++;
        if (
          path.includes("ort-wasm") ||
          path.startsWith("/ocr/") ||
          path.startsWith("/_app/")
        )
          return route.continue();
        path = path.replace(/^\/workspace(?=\/scan-index\/)/, "");
        if (!path.startsWith("/scan-index/")) return;
        packages.push(path);
        if (paused) return hold.then(() => route.abort());
        if (path === "/scan-index/manifest.json")
          return route.fulfill({
            json: {
              indexes: { magic: { ...meta, file, bytes: index.length } },
            },
          });
        if (path === "/scan-index/" + file)
          return route.fulfill({ body: index });
        if (path === "/scan-index/" + modelUrl)
          return route.fulfill({ body: corrupt ? Buffer.from("bad") : model });
        return route.abort();
      },
    );
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    const install = async () => {
      await click("Download and verify magic model");
      await click("Confirm Download and verify magic model");
    };
    await moreTool(page, "Scan cards");
    await click("On device");
    await click("Magic");
    await install();
    await expect.poll(() => packages.length).toBe(1);
    await click("Cancel download");
    paused = false;
    resume();
    await expect(page.getByText(/Download once/)).toBeVisible();
    await install();
    await expect(page.getByText(/Available offline/)).toBeVisible();
    corrupt = true;
    await install();
    await expect(page.getByText(/failed SHA-256/).first()).toBeVisible();
    await page.reload();
    await moreTool(page, "Scan cards");
    await expect(page.getByText(/Available offline/)).toBeVisible();
    // WebKit request routing can stall local blob workers after a reload.
    // Stop mocking before going offline and observe real request attempts.
    await page.unrouteAll({ behavior: "wait" });
    const offlineRequests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (
        path.includes("/scan-index/") ||
        path.includes("/cards/scan") ||
        path.includes("/ocr/") ||
        path.includes("ort-wasm")
      )
        offlineRequests.push(path);
    });
    await page.context().setOffline(true);
    const picker = page.waitForEvent("filechooser");
    await click("Import photos");
    const printed = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 850;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 600, 850);
      ctx.fillStyle = "black";
      for (let y = 40; y < 650; y += 36) ctx.fillRect(80, y, 440, 12);
      ctx.font = "bold 36px sans-serif";
      ctx.fillText("042/123", 16, 820);
      return canvas.toDataURL().split(",")[1];
    });
    await (
      await picker
    ).setFiles({
      name: "printed.png",
      mimeType: "image/png",
      buffer: Buffer.from(printed, "base64"),
    });
    await expect(page.getByText(/ONE · 23 · one/)).toBeVisible();
    await expect(page.getByText(/TWO · 42 · two/)).toBeVisible();
    await expect(
      page.getByText(/Check the set and collector number/),
    ).toBeVisible();
    await click("Read collector number");
    await expect(
      page.getByText(/Collector number match · TWO · 42/),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add selections to tray", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Sample", exact: true })
      .nth(1)
      .click();
    await click("Add selections to tray");
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
    await click("Rotate 90° and retry");
    await expect(page.getByText(/90° clockwise/)).toBeVisible();
    const blank = await page.evaluate(
      () => document.createElement("canvas").toDataURL().split(",")[1],
    );
    const retry = page.waitForEvent("filechooser");
    await click("Import photos");
    await (
      await retry
    ).setFiles({
      name: "blank.png",
      mimeType: "image/png",
      buffer: Buffer.from(blank, "base64"),
    });
    await expect(page.getByText(/No confident match/).first()).toBeVisible();
    // Even a perfect embedding with a single eligible printing must not
    // turn a known card back into an addition.
    await page.getByLabel("Set code hint").fill("TWO");
    await expect(page.getByText(/No confident match/)).toHaveCount(0);
    const back = page.waitForEvent("filechooser");
    await click("Import photos");
    await (
      await back
    ).setFiles(process.cwd() + "/public/card-backs/lorcana.png");
    await expect(page.getByText(/No confident match/).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sample", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
    await page.getByLabel("Binder page", { exact: true }).check();
    await click("2 × 2");
    const sheet = page.waitForEvent("filechooser");
    await click("Import photos");
    await (
      await sheet
    ).setFiles({
      name: "binder.png",
      mimeType: "image/png",
      buffer: Buffer.from(printed, "base64"),
    });
    await click("Align binder grid");
    const corners = page.getByLabel("Place selected page corner");
    await corners.click({ position: { x: 18, y: 20 } });
    await expect(page.locator("svg polygon")).toHaveCount(5);
    const first = page.locator("svg polygon").first();
    await expect(first).not.toHaveAttribute("points", /^0,0 /);
    await click("Scan aligned pockets");
    await expect(
      page.getByRole("button", { name: "Slot 4", exact: true }),
    ).toBeVisible();
    await expect(page.locator("svg polygon")).toHaveCount(4);
    await expect(first).not.toHaveAttribute("points", /^0,0 /);
    await expect(
      page.getByRole("button", { name: "Add selections to tray", exact: true }),
    ).toBeDisabled();
    await expect(page.getByText(/1 of 1 selected/)).toBeVisible();
    expect(offlineRequests).toEqual([]);
    expect(uploads).toBe(0);
    expect(packages).toHaveLength(7);
    await click("Remove magic download");
    await click("Confirm Remove magic download");
    await expect(page.getByText(/Download once/)).toBeVisible();
  });
});
