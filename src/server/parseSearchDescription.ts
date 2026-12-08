import { createServerFn } from "@tanstack/react-start";
import * as Sentry from "@sentry/tanstackstart-react";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { names } from "../data/behaviors";
import { searchPlaces } from "./geocode";

const MODEL = "claude-sonnet-5-5";
const MAX_DESCRIPTION_LENGTH = 4000;
// Each turn can look up a place; a handful covers the last known point plus a
// destination with a retry or two.
const MAX_TURNS = 6;

const profileKeys = Object.keys(names.profiles) as [string, ...string[]];
const environmentKeys = Object.keys(names.environments) as [string, ...string[]];
const terrainKeys = Object.keys(names.terrain) as [string, ...string[]];

const PointSchema = z.object({ lat: z.number(), lng: z.number() });

const SearchDescriptionSchema = z.object({
  profile: z
    .enum(profileKeys)
    .nullable()
    .describe("Best-matching lost person behavior category, or null if unclear."),
  environment: z.enum(environmentKeys).nullable(),
  terrain: z.enum(terrainKeys).nullable(),
  last_known_place: z
    .string()
    .nullable()
    .describe("Name of the place the subject was last seen, as written in the text, or null."),
  last_known_point: PointSchema.nullable().describe(
    "Coordinates of the last known point in decimal degrees, or null.",
  ),
  last_known_point_source: z
    .enum(["stated", "geocoded", "estimated"])
    .nullable()
    .describe(
      "'stated' if the text gives the coordinates, 'geocoded' if taken from a search_places result, 'estimated' if you supplied them yourself.",
    ),
  bearing_degrees: z
    .number()
    .nullable()
    .describe(
      "Compass direction of travel in degrees clockwise from true north, when the text states one. Null when the subject was heading toward a place instead.",
    ),
  heading_toward_point: PointSchema.nullable().describe(
    "Coordinates of the place the subject was heading toward, when the text names one. Null otherwise.",
  ),
  summary: z
    .string()
    .describe("One short sentence restating the subject and situation."),
});

export type SearchDescription = z.infer<typeof SearchDescriptionSchema>;

export type ParseSearchDescriptionResult =
  | { ok: true; data: SearchDescription }
  | { ok: false; error: string };

const SearchPlacesInput = z.object({ query: z.string() });

const SEARCH_PLACES_TOOL: Anthropic.Beta.BetaTool = {
  name: "search_places",
  description:
    "Search Mapbox and OpenStreetMap for a named place (peak, trailhead, campground, viewpoint, lake, road, town, address) and get candidates from both, each with its source, coordinates, category and full location. The sources complement each other: Mapbox is often better for landmarks, OpenStreetMap for backcountry features like viewpoints, trailheads and campgrounds. Include region context in the query, e.g. 'Half Dome, Yosemite National Park' or 'Mount Si Trailhead, Washington'. Candidates can be wrong (same-named streets or places in other states), so check each one's description and category against the incident before using it, and search again with a different query if none fits.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Place name with region context." },
    },
    required: ["query"],
    additionalProperties: false,
  },
};

function describeOptions(map: Record<string, string>) {
  return Object.entries(map)
    .map(([key, label]) => `- ${key}: ${label}`)
    .join("\n");
}

const SYSTEM_PROMPT = `You help search and rescue planners set up a lost person behavior map.
Read the planner's free-text description of a missing person incident and extract structured fields.

Subject profile categories (from Koester's Lost Person Behavior / ISRID):
${describeOptions(names.profiles)}

Environments:
${describeOptions(names.environments)}

Terrain:
${describeOptions(names.terrain)}

Guidance:
- Pick the profile that best fits the subject's activity and condition. Age, cognitive state and purpose matter: a 5 year old is child4to6 even if they were hiking; someone with Alzheimer's is dementia; someone suicidal is despondent.
- Infer environment and terrain from the location when the text doesn't say (e.g. Sierra Nevada backcountry is temperate + mtn, Mojave desert is dry + flat, a city park is urban). Use null when you can't tell.
- If the text gives coordinates (decimal, DMS or UTM), convert them to decimal degrees and mark them 'stated'; don't search for them.
- If the text names the last known place, use search_places to find it and take the coordinates of the candidate that matches. Prefer the feature itself (a viewpoint, peak or campground) over a road named after it. Mark these 'geocoded'.
- If searching doesn't turn up a match, you may estimate coordinates yourself for a well-known place and mark them 'estimated'. If the place is vague, ambiguous or unfamiliar, return null rather than guessing.
- Convert stated compass directions to bearing_degrees (north = 0, east = 90). If the subject was heading toward a named place, search for it too and return its coordinates as heading_toward_point instead of a bearing.
- Never invent details that aren't supported by the text.`;

async function runSearchPlaces(input: unknown): Promise<{ content: string; isError: boolean }> {
  const parsed = SearchPlacesInput.safeParse(input);
  if (!parsed.success) return { content: "Invalid input: query is required.", isError: true };
  try {
    const candidates = await Sentry.startSpan({ name: "Geocoding place for Claude" }, () =>
      searchPlaces(parsed.data.query),
    );
    return {
      content: candidates.length ? JSON.stringify(candidates) : "No results.",
      isError: false,
    };
  } catch (error) {
    Sentry.captureException(error);
    return { content: "Place search is unavailable right now.", isError: true };
  }
}

export const parseSearchDescription = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const description =
      typeof input === "object" && input !== null && "description" in input
        ? String((input as { description: unknown }).description).trim()
        : "";
    if (!description) throw new Error("Description is required.");
    return { description: description.slice(0, MAX_DESCRIPTION_LENGTH) };
  })
  .handler(({ data }): Promise<ParseSearchDescriptionResult> =>
    Sentry.startSpan(
      { name: "Parsing search description with Claude" },
      async (): Promise<ParseSearchDescriptionResult> => {
        if (!process.env.ANTHROPIC_API_KEY) {
          return { ok: false, error: "Description parsing is not configured on this server." };
        }
        const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
        const { betaZodOutputFormat } = await import("@anthropic-ai/sdk/helpers/beta/zod");
        const client = new AnthropicClient();
        const messages: Anthropic.Beta.BetaMessageParam[] = [
          { role: "user", content: data.description },
        ];
        try {
          for (let turn = 0; turn < MAX_TURNS; turn++) {
            const response = await client.beta.messages.parse({
              model: MODEL,
              max_tokens: 4000,
              betas: ["server-side-fallback-2026-07-01"],
              fallbacks: "default",
              output_config: {
                effort: "low",
                format: betaZodOutputFormat(SearchDescriptionSchema),
              },
              system: SYSTEM_PROMPT,
              tools: [SEARCH_PLACES_TOOL],
              messages,
            });

            if (response.stop_reason === "refusal") {
              return { ok: false, error: "Could not process that description." };
            }

            if (response.stop_reason === "tool_use") {
              // Pass the assistant turn back unchanged (thinking blocks included).
              messages.push({ role: "assistant", content: response.content });
              const toolResults: Anthropic.Beta.BetaToolResultBlockParam[] = [];
              // Sequential on purpose: the geocoder is rate limited.
              for (const block of response.content) {
                if (block.type !== "tool_use") continue;
                const result =
                  block.name === SEARCH_PLACES_TOOL.name
                    ? await runSearchPlaces(block.input)
                    : { content: `Unknown tool ${block.name}.`, isError: true };
                toolResults.push({
                  type: "tool_result",
                  tool_use_id: block.id,
                  content: result.content,
                  is_error: result.isError,
                });
              }
              messages.push({ role: "user", content: toolResults });
              continue;
            }

            if (!response.parsed_output) {
              return { ok: false, error: "Could not understand that description." };
            }
            return { ok: true, data: response.parsed_output };
          }
          return { ok: false, error: "Took too long to read that description. Try simplifying it." };
        } catch (error) {
          Sentry.captureException(error);
          if (error instanceof AnthropicClient.RateLimitError) {
            return { ok: false, error: "Too many requests. Try again in a moment." };
          }
          return { ok: false, error: "Couldn't read that description. Try again, or skip." };
        }
      },
    ),
  );
