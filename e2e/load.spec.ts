import { test, expect } from "@playwright/test";
import { gotoHome, gotoStart, openProject } from "./helpers";

test("a new search opens with the start dialog over the map", async ({ page }) => {
  await gotoStart(page);
  await expect(page).toHaveTitle("SARMapper");
  await expect(page.locator(".mapboxgl-canvas")).toBeAttached();
  await expect(page.getByLabel("Situation description")).toBeFocused();
});

test("?manual opens a search with a planning point and no dialog", async ({ page }) => {
  await page.goto("/?manual");
  await page.locator(".ipp-marker").waitFor({ state: "attached" });
  await expect(page.getByRole("dialog", { name: "Who's missing?" })).toBeHidden();
});

test("the searches page loads with the prompt", async ({ page }) => {
  await gotoHome(page);
  await expect(page.getByRole("heading", { level: 1, name: "Who's missing?" })).toBeVisible();
});

test("old share links open as a project", async ({ page }) => {
  await openProject(page, "ipp=-119.3,37.7&b=dementia");
  await expect(page.getByRole("link", { name: "SARMapper" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Assistant" })).toBeVisible();
});

test("unknown projects show a not-found page", async ({ page }) => {
  await page.goto("/p/00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("heading", { name: "Search not found" })).toBeVisible();
});

test("picking an example enables Send", async ({ page }) => {
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "message", content: [], stop_reason: "end_turn" }) + "\n",
    }),
  );
  await gotoStart(page);
  const dialog = page.getByRole("dialog", { name: "Who's missing?" });
  const send = dialog.getByRole("button", { name: "Send" });
  await expect(send).toBeDisabled();
  await dialog.getByRole("button", { name: "Child, Yosemite Valley" }).click();
  await expect(page.getByLabel("Situation description")).toHaveValue(/Mirror Lake/);
  await expect(send).toBeEnabled();
  await send.click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);
});

test("picking an example asks before replacing typed text", async ({ page }) => {
  await gotoStart(page);
  const input = page.getByLabel("Situation description");
  await input.fill("My own notes");
  await page.getByRole("button", { name: "Child, Yosemite Valley" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Replace your description?" });
  await confirm.getByRole("button", { name: "Keep my text" }).click();
  await expect(input).toHaveValue("My own notes");

  await page.getByRole("button", { name: "Child, Yosemite Valley" }).click();
  await confirm.getByRole("button", { name: "Replace" }).click();
  await expect(input).toHaveValue(/Mirror Lake/);

  // Text that already matches an example is replaced without asking.
  await page.getByRole("button", { name: "Dementia, Yosemite" }).click();
  await confirm.getByRole("button", { name: "Replace" }).click();
  await page.getByRole("button", { name: "Dementia, Yosemite" }).click();
  await expect(confirm).toBeHidden();
});

test("a search can be set up by hand", async ({ page }) => {
  await gotoStart(page);
  await page.getByRole("button", { name: "Set it up myself" }).click();
  await expect(page.getByRole("dialog", { name: "Who's missing?" })).toBeHidden();
  // Setting up by hand starts from a planning point, so the rings show at once.
  await page.locator(".ipp-marker").waitFor({ state: "attached" });
  await expect(page.getByRole("button", { name: "What do these rings mean for this subject?" })).toBeVisible();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);

  // Describing the incident later names the search from that message.
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "message", content: [], stop_reason: "end_turn" }) + "\n",
    }),
  );
  await page.getByLabel("Message the assistant").fill("Hunter overdue near Spencer Butte. Truck at the trailhead.");
  await page.getByLabel("Message the assistant").press("Enter");
  await expect(page).toHaveTitle(/^Hunter overdue near Spencer Butte · SARMapper$/);
});

test("the search can be renamed from the navbar, and keeps its name", async ({ page }) => {
  await page.goto("/?manual");
  await page.locator(".ipp-marker").waitFor({ state: "attached" });
  // The planning point makes the search worth saving: it gets its own URL.
  await page.waitForURL(/\/p\//);

  await page.getByRole("button", { name: /^Rename search/ }).click();
  const input = page.getByRole("textbox", { name: "Search name" });
  await input.fill("Smith party, Rae Lakes");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Rename search: Smith party, Rae Lakes" })).toBeVisible();
  await expect(page).toHaveTitle("Smith party, Rae Lakes · SARMapper");

  // Escape leaves the name as it was.
  await page.getByRole("button", { name: /^Rename search/ }).click();
  await input.fill("Something else");
  await input.press("Escape");
  await expect(page.getByRole("button", { name: "Rename search: Smith party, Rae Lakes" })).toBeVisible();

  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByRole("button", { name: "Rename search: Smith party, Rae Lakes" })).toBeVisible();
});
