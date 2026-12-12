import { test, expect } from "@playwright/test";
import { openProject } from "./helpers";

const readSaved = (page: import("@playwright/test").Page) =>
  page.evaluate((id) => {
    const raw = localStorage.getItem(`sarmapper:project:${id}`);
    return raw ? JSON.parse(raw) : null;
  }, page.url().split("/p/")[1]);

test("markers can be added and designated as the IPP and direction of travel", async ({ page }) => {
  await openProject(page);
  // An old share link's planning point opens as the IPP marker.
  await page.getByRole("button", { name: "Open map objects" }).click();
  const panel = page.getByRole("region", { name: "Map objects" });
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(panel.getByRole("listitem")).toContainText("IPP");

  // Add a marker at the map center and name it.
  await panel.getByRole("button", { name: "Marker", exact: true }).click();
  const name = panel.getByLabel("Marker name");
  await name.fill("Summit");
  await name.press("Enter");
  await expect(page.locator(".object-marker-label", { hasText: "Summit" })).toBeAttached();

  // The subject was heading for it.
  await panel.getByRole("radio", { name: "Heading to" }).click();
  await expect(panel.getByRole("radio", { name: "Heading to" })).toBeChecked();
  await expect(page.locator(".object-marker.travel-target")).toHaveCount(1);
  await expect(page.locator(".destination-marker")).toHaveCount(1);
  await expect
    .poll(async () => (await readSaved(page))?.map.travel?.kind)
    .toBe("toward");

  // Making it the IPP instead keeps the heading as a bearing.
  await panel.getByRole("radio", { name: "IPP / LKP" }).click();
  await expect(panel.getByLabel("Direction of travel bearing in degrees")).not.toHaveValue("");
  await expect(page.locator(".object-marker-label", { hasText: "Summit" }).locator("..")).toHaveClass(
    /ipp-marker/,
  );
  await expect(page.locator(".ipp-marker")).toHaveCount(1);
  const saved = await (async () => {
    await expect.poll(async () => (await readSaved(page))?.map.travel?.kind).toBe("bearing");
    return readSaved(page);
  })();
  const summit = saved.map.objects.find((o: { name: string }) => o.name === "Summit");
  expect(saved.map.ippId).toBe(summit.id);
  expect(saved.map.objects).toHaveLength(2);

  // Deleting the IPP clears the setup but keeps the other marker.
  await panel.getByRole("button", { name: "Delete marker" }).click();
  await expect(page.locator(".object-marker")).toHaveCount(1);
  await expect(page.locator(".destination-marker")).toHaveCount(0);
  // Back on the list, with one marker left and no IPP.
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(panel.getByText("No IPP set. Open a marker to make it the IPP.")).toBeVisible();
});

test("the context menu adds a marker where it was opened", async ({ page }) => {
  await openProject(page);
  const map = page.locator("#map");
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.7, { button: "right" });
  await page.getByRole("menuitem", { name: "Add marker here" }).click();
  // The new marker opens in the panel, ready to name.
  await expect(page.getByLabel("Marker name")).toHaveValue("Marker 1");
  await expect(page.locator(".object-marker")).toHaveCount(2);
});
