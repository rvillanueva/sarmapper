import { test, expect, type Route } from "@playwright/test";

/**
 * Drives the assistant sidebar against a scripted /api/chat so the browser's
 * agent loop and map tools run without calling Claude.
 */

const ndjson = (events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";

function turn(content: unknown[], stopReason: string) {
  const events: unknown[] = [];
  for (const block of content as { type: string; text?: string; name?: string }[]) {
    if (block.type === "text") events.push({ type: "text", text: block.text });
    if (block.type === "tool_use") events.push({ type: "tool_use_start", name: block.name });
  }
  events.push({ type: "message", content, stop_reason: stopReason });
  return ndjson(events);
}

test("assistant sets up the map with tools", async ({ page }) => {
  const requests: { messages: { role: string; content: unknown }[] }[] = [];
  await page.route("**/api/chat", async (route: Route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const responses = [
      turn(
        [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "set_subject_profile",
            input: { profile: "dementia", environment: "temperate", terrain: "flat" },
          },
          {
            type: "tool_use",
            id: "toolu_2",
            name: "set_last_known_point",
            input: { lat: 37.8651, lng: -119.5383 },
          },
          {
            type: "tool_use",
            id: "toolu_3",
            name: "set_direction_of_travel",
            input: { bearing_degrees: 90 },
          },
          { type: "tool_use", id: "toolu_4", name: "set_map_view", input: { fit: "search_area" } },
        ],
        "tool_use",
      ),
      turn([{ type: "text", text: "Set up a dementia search heading east." }], "end_turn"),
    ];
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: responses[requests.length - 1] ?? turn([], "end_turn"),
    });
  });

  await page.goto("/?ipp=-119.3,37.7");
  // The map canvas is created after hydration, so clicks from here on work.
  await expect(page.locator(".mapboxgl-canvas")).toBeAttached();
  await page.getByRole("button", { name: "Assistant" }).click();
  const input = page.getByLabel("Message the assistant");
  await input.fill("Elderly man with dementia walked east from Tuolumne Meadows.");
  await input.press("Enter");

  await expect(page.getByText("Set up a dementia search heading east.")).toBeVisible();
  await expect(page.getByText("Set subject profile")).toBeVisible();
  await expect(page.getByText("90° E")).toBeVisible();

  // The second request carries every tool result, and the first the app state.
  expect(requests).toHaveLength(2);
  const firstUser = requests[0].messages[0].content as { text: string }[];
  expect(firstUser[1].text).toContain("<app_state>");
  const results = requests[1].messages[2].content as { tool_use_id: string; is_error: boolean }[];
  expect(results.map((r) => r.tool_use_id)).toEqual(["toolu_1", "toolu_2", "toolu_3", "toolu_4"]);
  expect(results.every((r) => !r.is_error)).toBe(true);

  // The map state followed: URL holds the new IPP, direction and profile.
  await expect(page).toHaveURL(/dementia/);
  await expect(page).toHaveURL(/37\.8651/);
});

test("new search dialog sends the incident to the assistant", async ({ page }) => {
  const requests: { messages: { role: string; content: { text: string }[] }[] }[] = [];
  await page.route("**/api/chat", async (route: Route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: turn([{ type: "text", text: "Plotting the search area now." }], "end_turn"),
    });
  });

  // No planning point in the URL, so the dialog opens.
  await page.goto("/");
  await expect(page.locator(".mapboxgl-canvas")).toBeAttached();
  const dialog = page.getByRole("dialog", { name: "New search" });
  await dialog.getByRole("button", { name: "Child, Yosemite Valley" }).click();
  await expect(dialog.getByLabel("Situation description")).toHaveValue(/Mirror Lake/);
  await dialog.getByRole("button", { name: "Plot search area" }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText("Plotting the search area now.")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].messages[0].content[0].text).toContain("6-year-old girl");
});
