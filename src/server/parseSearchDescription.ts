import { createServerFn } from "@tanstack/react-start";
import * as Sentry from "@sentry/tanstackstart-react";
import { z } from "zod";
import { names } from "../data/behaviors";

const MAX_DESCRIPTION_LENGTH = 4000;

const profileKeys = Object.keys(names.profiles) as [string, ...string[]];
const environmentKeys = Object.keys(names.environments) as [string, ...string[]];
const terrainKeys = Object.keys(names.terrain) as [string, ...string[]];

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
  last_known_point: z
    .object({ lat: z.number(), lng: z.number() })
    .nullable()
    .describe("Coordinates of the last known point in decimal degrees, or null."),
  last_known_point_source: z
    .enum(["stated", "estimated"])
    .nullable()
    .describe(
      "'stated' if the text gives the coordinates, 'estimated' if you supplied them for a named place.",
    ),
  bearing_degrees: z
    .number()
    .nullable()
    .describe("Direction of travel in degrees clockwise from true north, or null."),
  summary: z
    .string()
    .describe("One short sentence restating the subject and situation."),
});

export type SearchDescription = z.infer<typeof SearchDescriptionSchema>;

export type ParseSearchDescriptionResult =
  | { ok: true; data: SearchDescription }
  | { ok: false; error: string };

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
- If the text gives coordinates (decimal, DMS or UTM), convert them to decimal degrees and mark them 'stated'.
- If the text only names a place, give your best estimate of its coordinates and mark them 'estimated', but only for a specific, well-known place (a named peak, trailhead, campground, lake, town). If the place is vague, ambiguous or unfamiliar to you, return null coordinates rather than guessing.
- Convert stated directions to degrees (north = 0, east = 90). If the subject was heading toward a named place whose position relative to the last known point you know, give the approximate bearing to it. Otherwise null.
- Never invent details that aren't supported by the text.`;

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
    Sentry.startSpan({ name: "Parsing search description with Claude" }, async (): Promise<ParseSearchDescriptionResult> => {
      if (!process.env.ANTHROPIC_API_KEY) {
        return { ok: false, error: "Description parsing is not configured on this server." };
      }
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      const { betaZodOutputFormat } = await import("@anthropic-ai/sdk/helpers/beta/zod");
      const client = new Anthropic();
      try {
        const response = await client.beta.messages.parse({
          model: "claude-sonnet-5-5",
          max_tokens: 2000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: {
            effort: "low",
            format: betaZodOutputFormat(SearchDescriptionSchema),
          },
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: data.description }],
        });
        if (response.stop_reason === "refusal") {
          return { ok: false, error: "Could not process that description." };
        }
        if (!response.parsed_output) {
          return { ok: false, error: "Could not understand that description." };
        }
        return { ok: true, data: response.parsed_output };
      } catch (error) {
        Sentry.captureException(error);
        if (error instanceof Anthropic.RateLimitError) {
          return { ok: false, error: "Too many requests. Try again in a moment." };
        }
        return { ok: false, error: "Description parsing failed. Fill in the fields below instead." };
      }
    }),
  );
