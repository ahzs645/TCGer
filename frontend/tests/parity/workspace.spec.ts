import { expect, test, type Page } from "@playwright/test";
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
  await page.getByRole("button", { name: "Return to dashboard" }).click();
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
