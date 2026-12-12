import { test, expect, type Route } from "@playwright/test";
import { gotoHome, gotoStart, openProject } from "./helpers";

/**
 * Drives the assistant chat against a scripted /api/chat so the browser's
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

  await openProject(page);
  const input = page.getByLabel("Message the assistant");
  await input.fill("Elderly man with dementia walked east from Tuolumne Meadows.");
  await input.press("Enter");

  await expect(page.getByText("Set up a dementia search heading east.")).toBeVisible();
  // The four calls collapse to one line showing the last; the count expands them.
  await expect(page.getByText("Move map")).toBeVisible();
  await expect(page.getByText("Set subject profile")).toBeHidden();
  await page.getByRole("button", { name: "4 steps" }).click();
  await expect(page.getByText("Set subject profile")).toBeVisible();
  await expect(page.getByText("90° E")).toBeVisible();

  // The second request carries every tool result, and the first the app state.
  expect(requests).toHaveLength(2);
  const firstUser = requests[0].messages[0].content as { text: string }[];
  expect(firstUser[1].text).toContain("<app_state>");
  const results = requests[1].messages[2].content as { tool_use_id: string; is_error: boolean }[];
  expect(results.map((r) => r.tool_use_id)).toEqual(["toolu_1", "toolu_2", "toolu_3", "toolu_4"]);
  expect(results.every((r) => !r.is_error)).toBe(true);

  // The project saved the new map state and the conversation.
  const projectId = page.url().split("/p/")[1];
  const readSaved = async () =>
    JSON.parse(
      (await page.evaluate((id) => localStorage.getItem(`sarmapper:project:${id}`), projectId)) ??
        "null",
    );
  const savedIpp = (saved: any) =>
    saved?.map.objects?.find((o: { id: string }) => o.id === saved.map.ippId);
  await expect.poll(async () => savedIpp(await readSaved())?.lngLat.lat).toBe(37.8651);
  const saved = await readSaved();
  expect(saved.map.travel).toEqual({ kind: "bearing", bearing: 90 });
  expect(saved.map.behaviorHierarchy[0]).toBe("dementia");
  await expect
    .poll(async () =>
      (await readSaved()).items.some((i: { text?: string }) =>
        i.text?.includes("dementia search"),
      ),
    )
    .toBe(true);

  // Reloading restores the conversation.
  await page.reload();
  await expect(page.getByText("Set up a dementia search heading east.")).toBeVisible();
});

test("the start dialog sends the incident to the assistant", async ({ page }) => {
  const requests: { messages: { role: string; content: { text: string }[] }[] }[] = [];
  await page.route("**/api/chat", async (route: Route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: turn([{ type: "text", text: "Plotting the search area now." }], "end_turn"),
    });
  });

  await gotoStart(page);
  // Nothing is saved until the search has something in it.
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "Child, Yosemite Valley" }).click();
  await expect(page.getByLabel("Situation description")).toHaveValue(/Mirror Lake/);
  await page.getByLabel("Situation description").press("Enter");

  await expect(page.getByRole("dialog", { name: "Who's missing?" })).toBeHidden();
  await expect(page.getByText("Plotting the search area now.")).toBeVisible();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);
  expect(requests).toHaveLength(1);
  expect(requests[0].messages[0].content[0].text).toContain("6-year-old girl");

  // The search shows up in the searches list, titled from the prompt.
  await gotoHome(page);
  await expect(page.getByRole("link", { name: /6-year-old girl/ }).first()).toBeVisible();
});

test("the searches page starts a search from its prompt", async ({ page }) => {
  await page.route("**/api/chat", (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: turn([{ type: "text", text: "On it." }], "end_turn"),
    }),
  );
  await gotoHome(page);
  await page.getByLabel("Situation description").fill("Hiker overdue on Mt Si.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+$/);
  await expect(page.getByText("On it.")).toBeVisible();
});
