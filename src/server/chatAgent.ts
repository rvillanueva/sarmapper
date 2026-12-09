import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { names } from "../data/behaviors";
import { TOOL_DEFINITIONS } from "../chat/tools";

const MODEL = "claude-opus-5-5";
const MAX_MESSAGES = 300;
const MAX_REQUEST_CHARS = 600_000;

function describeOptions(map: Record<string, string>) {
  return Object.entries(map)
    .map(([key, label]) => `- ${key}: ${label}`)
    .join("\n");
}

// Kept byte-for-byte stable across requests so the prompt cache holds.
const SYSTEM_PROMPT = `You are the assistant built into SARMapper, a planning map for search and rescue (SAR) incidents. You work alongside a search planner, and you can operate the map directly with your tools: place the last known point, set the direction of travel, choose the lost person behavior profile, move and restyle the map, and configure and run the movement simulation.

How the app works:
- The last known point (LKP), also called the initial planning point (IPP), is the orange marker. Around it the app draws distance rings at the 25%, 50%, 75% and 95% quantiles of straight-line distance from the IPP to where subjects of the selected profile were found, from Koester's Lost Person Behavior / ISRID data. A distance of 0 means the dataset has no value for that quantile.
- The direction-of-travel arrow marks the subject's intended heading. The app shades the likely dispersion around it.
- The behavior profile is a hierarchy: profile, then environment, then terrain. Not every profile has every split; the app falls back to the closest available one and the tool result says which was used.
- The movement simulation (experimental) walks thousands of simulated subjects over real terrain, trails, roads and water using movement strategies calibrated to the profile's distance statistics, then ranks hotspots where they clustered. Its movement rules are unvalidated estimates. Present hotspots as places where simulated subjects clustered, not as probabilities of area, and keep the distance rings as the primary reference.

Profiles:
${describeOptions(names.profiles)}

Environments:
${describeOptions(names.environments)}

Terrain:
${describeOptions(names.terrain)}

Each user message ends with an <app_state> block: a JSON snapshot of the map taken when the planner sent it. Use it instead of asking the planner what is on the map. Tool results report what changed.

Working with the planner:
- When the planner describes an incident, set the map up from it: pick the profile (age, cognitive state and activity matter: a 5-year-old hiker is child4to6, someone with Alzheimer's is dementia, someone suicidal is despondent), infer environment and terrain from the location, place the last known point, set the direction of travel if one is known, and fit the view to the search area. Then summarize what you set and the key ring distances.
- When you place the last known point at a named place, pass place_name: it becomes the search's title in the planner's list.
- Find named places with search_places and check candidates against the incident; prefer the feature itself (a trailhead or campground) over a road named after it. If coordinates are given (decimal, DMS or UTM), convert them to decimal degrees yourself. If you can't locate a place confidently, say so and ask rather than guessing.
- Act directly on clear requests. Ask a short question when a request is ambiguous in a way that changes what you would put on the map.
- Run the simulation when the planner asks for it or when hotspots would clearly help answer their question. After a run, describe the top hotspots by where they are (distance and bearing from the IPP, nearby features if known) and their size, and mention any warnings.
- Never invent incident details. Be clear about what comes from statistics, what comes from the experimental simulation, and what is your own judgement. Final search decisions belong to the planner and the incident command.

Style: replies appear in the main chat column, with the map beside it. Keep them concise and concrete: a few sentences or a brief hyphen list. Replies render as Markdown: use bold for key figures, short lists, and a small table when comparing hotspots or profiles. Avoid headings in short replies. Use km with one decimal, and compass bearings in degrees with a cardinal direction (e.g. 45° NE).`;

const ContentSchema = z.union([z.string(), z.array(z.looseObject({ type: z.string() }))]);
const RequestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: ContentSchema }))
    .min(1)
    .max(MAX_MESSAGES),
});

/** One line of the NDJSON stream sent to the browser. */
export type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "progress"; text: string }
  | { type: "tool_use_start"; name: string }
  | {
      type: "message";
      content: Anthropic.Beta.BetaContentBlock[];
      stop_reason: Anthropic.Beta.BetaStopReason | null;
    }
  | { type: "error"; error: string };

function json(status: number, error: string) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Runs one assistant turn and streams it back as NDJSON. The browser owns the
 * agent loop: it runs the tool calls against the map and posts the results
 * back here for the next turn.
 */
export async function handleChatRequest(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(503, "The assistant is not configured on this server.");
  }
  const raw = await request.text();
  if (raw.length > MAX_REQUEST_CHARS) {
    return json(413, "This conversation is too long. Start a new one.");
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(raw);
  } catch {
    return json(400, "Invalid request.");
  }
  const parsed = RequestSchema.safeParse(parsedBody);
  if (!parsed.success) return json(400, "Invalid request.");
  const messages = parsed.data.messages as Anthropic.Beta.BetaMessageParam[];

  const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
  const client = new AnthropicClient();
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    start: (controller) =>
      Sentry.startSpan({ name: "Chat assistant turn" }, async () => {
        const send = (event: ChatStreamEvent) =>
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        try {
          const stream = client.beta.messages.stream(
            {
              model: MODEL,
              max_tokens: 32000,
              betas: ["server-side-fallback-2026-07-01", "thinking-display-updates-2026-08-18"],
              fallbacks: "default",
              thinking: { type: "adaptive", display: "updates" },
              output_config: { effort: "medium" },
              cache_control: { type: "ephemeral" },
              system: SYSTEM_PROMPT,
              tools: TOOL_DEFINITIONS.map((t) => ({ ...t, strict: true })),
              messages,
            },
            { signal: request.signal },
          );
          for await (const event of stream) {
            if (event.type === "content_block_delta") {
              if (event.delta.type === "text_delta") {
                send({ type: "text", text: event.delta.text });
              } else if (event.delta.type === "thinking_delta" && event.delta.thinking) {
                send({ type: "progress", text: event.delta.thinking });
              }
            } else if (
              event.type === "content_block_start" &&
              event.content_block.type === "tool_use"
            ) {
              send({ type: "tool_use_start", name: event.content_block.name });
            }
          }
          const message = await stream.finalMessage();
          send({ type: "message", content: message.content, stop_reason: message.stop_reason });
        } catch (error) {
          if (request.signal.aborted) return;
          Sentry.captureException(error);
          let text = "The assistant ran into a problem. Try again.";
          if (error instanceof AnthropicClient.RateLimitError) {
            text = "Too many requests. Try again in a moment.";
          } else if (error instanceof AnthropicClient.BadRequestError) {
            text = "The assistant couldn't continue this conversation. Start a new one.";
          } else if (error instanceof AnthropicClient.APIConnectionError) {
            text = "Couldn't reach the assistant. Check your connection and try again.";
          }
          send({ type: "error", error: text });
        } finally {
          try {
            controller.close();
          } catch {
            // Already closed because the browser went away.
          }
        }
      }),
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
