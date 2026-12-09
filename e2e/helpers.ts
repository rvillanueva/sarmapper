import { expect, type Page } from "@playwright/test";

/**
 * Open a project with a planning point already placed. An old-style share
 * link on the home page is turned into a new project and redirects to it.
 * The map canvas is only created client-side, so its presence means the
 * project page has hydrated and clicks will work.
 */
export async function openProject(page: Page, query = "ipp=-119.3,37.7") {
  await page.goto(`/?${query}`);
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);
  await page.locator(".mapboxgl-canvas").waitFor({ state: "attached" });
  // The saved planning point is placed once the map style loads.
  await page.locator(".ipp-marker").waitFor({ state: "attached" });
}

/** Load the home page and wait for hydration (the recent list is read then). */
export async function gotoHome(page: Page) {
  await page.goto("/");
  // Set once the page has hydrated and read the recent searches.
  await page.locator("[data-ready]").waitFor({ state: "attached" });
}
