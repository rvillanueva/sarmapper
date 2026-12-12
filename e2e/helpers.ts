import { expect, type Page } from "@playwright/test";

/**
 * Load the app and wait until it's interactive. The page is prerendered, so
 * clicks that land before React hydrates do nothing; the map canvas is only
 * created client-side, so its presence means hydration has happened.
 */
export async function gotoApp(page: Page) {
  await page.goto("/");
  await page.locator(".mapboxgl-canvas").waitFor({ state: "attached" });
}

/**
 * With no `ipp` in the URL, a "New search" setup dialog opens and hides the
 * rest of the page. Skip it, then wait for the fallback planning point to be
 * placed (it's added once the map loads and is mirrored into the URL).
 */
export async function skipInitialSetup(page: Page) {
  const setup = page.getByRole("dialog", { name: "New search" });
  await setup.getByRole("button", { name: "Set it up myself", exact: true }).click();
  await expect(setup).toBeHidden();
  await expect(page).toHaveURL(/[?&]ipp=/);
}
