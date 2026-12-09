import { test, expect } from "@playwright/test";
import { gotoHome, openProject } from "./helpers";

test("home page loads with the prompt", async ({ page }) => {
  await gotoHome(page);
  await expect(page).toHaveTitle("SAR Mapper");
  await expect(page.getByRole("heading", { level: 1, name: "Who's missing?" })).toBeVisible();
});

test("old share links open as a project", async ({ page }) => {
  await openProject(page, "ipp=-119.3,37.7&b=dementia");
  await expect(page.getByRole("link", { name: "SAR Mapper" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Assistant" })).toBeVisible();
});

test("unknown projects show a not-found page", async ({ page }) => {
  await page.goto("/p/00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("heading", { name: "Search not found" })).toBeVisible();
});
