import { test, expect } from "@playwright/test";
import { gotoApp, skipInitialSetup } from "./helpers";

test("page loads and has title", async ({ page }) => {
  await gotoApp(page);
  await expect(page).toHaveTitle("SARMapper");
  await skipInitialSetup(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "SARMapper" }),
  ).toBeVisible();
});
