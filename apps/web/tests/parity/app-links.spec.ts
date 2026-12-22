import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import identities from "../../src/lib/release-identities.json";

async function enterDemo(page: Page) {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Enter Demo" }).click();
  await expect(page).toHaveURL(/\/demo\/dashboard$/);
}

test("[navigation.appLinks] canonical native URLs preserve web destinations and identifiers", async ({ request }) => {
  for (const [source, destination] of [
    ["/search?q=Black%20Lotus", "/cards?q=Black%20Lotus"],
    ["/binder/fixture-binder", "/collections?binder=fixture-binder"],
    ["/wishlist/fixture-wishlist", "/wishlists?wishlist=fixture-wishlist"],
  ]) {
    const response = await request.get(source, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location, response.url()).pathname + new URL(response.headers().location, response.url()).search).toBe(destination);
  }
});

test("[navigation.appLinks] a search link executes its supplied query", async ({ page }) => {
  await page.goto("/demo/?next=%2Fdemo%2Fcards%3Fq%3DPikachu");
  await page.getByRole("button", { name: "Enter Demo" }).click();
  await expect(page).toHaveURL(/\/demo\/cards\?q=Pikachu$/);
  await expect(page.getByLabel("Keyword", { exact: true })).toHaveValue("Pikachu");
  await expect(page.getByText("Pikachu", { exact: true }).first()).toBeVisible();
});

test("[navigation.appLinks] a direct demo link opens the same sample collection as the entry screen", async ({ page }) => {
  await page.goto("/demo/workspace");
  await expect(page.getByText("Cards owned", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("tcg-demo-mode"))).toBe("true");
  await page.goto("/demo/dashboard");
  await expect(page.getByRole("button", { name: "Open user menu" })).toBeVisible();
  // Leaving the demo must stay left until the visitor opens it again.
  await page.getByRole("button", { name: "Open user menu" }).click();
  await page.getByRole("menuitem", { name: /log ?out|sign ?out/i }).click();
  await expect(page).toHaveURL(/\/demo\/?$/);
  expect(await page.evaluate(() => localStorage.getItem("tcg-demo-mode"))).toBeNull();
});

test("[navigation.appLinks] demo entry rejects an external return destination", async ({ page }) => {
  await page.goto("/demo/?next=https%3A%2F%2Fevil.example");
  await page.getByRole("button", { name: "Enter Demo" }).click();
  await expect(page).toHaveURL(/\/demo\/dashboard$/);
});

test("[navigation.appLinks] a wishlist link selects its record and rejects a missing target", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("button", { name: "Open user menu" }).click();
  await page.getByRole("menuitem", { name: "Account & preferences" }).click();
  await page.getByLabel("Import portable backup").setInputFiles(path.resolve("../../mobile-parity/fixtures/portable-backup-v2.json"));
  await page.getByRole("button", { name: "Import reviewed backup" }).click();
  await expect(page.getByText("Import saved and inventory views refreshed. A recovery point is available.")).toBeVisible();
  await page.goto("/demo/collections?binder=missing-target");
  await expect(page.getByText("This binder is unavailable for the current account.")).toBeVisible();
  await page.goto("/demo/collections?binder=all");
  await expect(page.getByText("This binder is unavailable for the current account.")).toBeVisible();
  await page.goto("/demo/wishlists?wishlist=fixture-wishlist");
  await expect(page.getByRole("heading", { name: "Every Pikachu", exact: true }).first()).toBeVisible();
  await page.goto("/demo/wishlists?wishlist=missing-target");
  await expect(page.getByText("This wishlist is unavailable for the current account.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Every Pikachu", exact: true })).toHaveCount(0);
});

test("[navigation.appLinks] public association routes serve configured release identities", async ({ request }) => {
  const android = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 });
  expect(android.status()).toBe(200);
  expect(android.headers()["content-type"]).toContain("application/json");
  const links = await android.json();
  expect(links[0].target.package_name).toBe("com.ahmadjalil.tcger");
  expect(links[0].target.sha256_cert_fingerprints).toContain(identities.TCGER_ANDROID_CERT_SHA256);
  const ios = await request.get("/.well-known/apple-app-site-association", { maxRedirects: 0 });
  expect(ios.status()).toBe(200);
  expect(ios.headers()["content-type"]).toContain("application/json");
  expect((await ios.json()).applinks.details[0].appID).toBe(identities.TCGER_IOS_APP_ID);
});
