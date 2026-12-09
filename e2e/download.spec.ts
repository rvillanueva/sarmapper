import { test, expect, type Page } from "@playwright/test";
import { gotoApp, skipInitialSetup } from "./helpers";

async function openExportDialog(page: Page) {
  await gotoApp(page);
  await skipInitialSetup(page);

  await page.getByRole("button", { name: "Export" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export" });
  await expect(exportDialog).toBeVisible();
  return exportDialog;
}

test("can download GPX", async ({ page }) => {
  const dialog = await openExportDialog(page);
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "GPX" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.gpx$/);
  await download.saveAs("temp/" + download.suggestedFilename());
});

test("can download KML", async ({ page }) => {
  const dialog = await openExportDialog(page);
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "KML" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.kml$/);
  await download.saveAs("temp/" + download.suggestedFilename());
});
