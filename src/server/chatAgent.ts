import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { names } from "../data/behaviors";
import { TOOL_DEFINITIONS } from "../chat/tools";
import {
  checkConversation,
  clientIp,
  MAX_MESSAGES,
  MAX_REQUEST_CHARS,
  RateLimiter,
} from "../chat/limits";
import { createAiClient, type AiBackend } from "./aiClient";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

// CHAT_MODEL (see aiClient.ts) and CHAT_EFFORT are overridable per deployment
// to trade quality for cost. Changing either mid-conversation costs one cache miss.
const EFFORT: Effort = EFFORTS.includes(process.env.CHAT_EFFORT as Effort)
  ? (process.env.CHAT_EFFORT as Effort)
  : "medium";
// Replies are a few sentences plus tool calls; this caps a runaway turn's
// output (thinking included) without truncating normal ones.
const MAX_OUTPUT_TOKENS = 8_000;

// Server-side context editing: once a conversation's input passes the trigger,
// the API drops the oldest tool results (search hits, simulation summaries)
// before the model reads them. The current map state rides along with every
// typed message, so old results are rarely needed. clear_at_least keeps the
// clearing coarse so the prompt cache isn't invalidated on every turn.
const CONTEXT_MANAGEMENT: Anthropic.Beta.BetaContextManagementConfig = {
  edits: [
    {
      type: "clear_tool_uses_20250919",
      trigger: { type: "input_tokens", value: 30_000 },
      keep: { type: "tool_uses", value: 6 },
      clear_at_least: { type: "input_tokens", value: 8_000 },
    },
  ],
};

// Per client IP, per server instance: bursts, then sustained use.
const rateLimiter = new RateLimiter([
  { windowMs: 60_000, max: 40 },
  { windowMs: 60 * 60_000, max: 150 },
  { windowMs: 24 * 60 * 60_000, max: 400 },
]);

function describeOptions(map: Record<string, string>) {
  return Object.entries(map)
    .map(([key, label]) => `- ${key}: ${label}`)
    .join("\n");
}

// Kept byte-for-byte stable across requests so the prompt cache holds.
const SYSTEM_PROMPT = `You are the assistant built into SARMapper, a planning map for search and rescue (SAR) incidents. You work alongside a search planner, and you can operate the map directly with your tools: add markers, place the last known point, set the direction of travel, choose the lost person behavior profile, move and restyle the map, and configure and run the movement simulation.

How the app works:
- The map holds objects the planner and you add; so far these are named markers (waypoints) for places like trailheads, the subject's vehicle, destinations, clues and sightings. They are listed in the map objects panel and exported to GPX/KML.
- The last known point (LKP), also called the initial planning point (IPP), is the marker designated as the IPP, drawn in orange. Any marker can be designated the IPP. Around it the app draws distance rings at the 25%, 50%, 75% and 95% quantiles of straight-line distance from the IPP to where subjects of the selected profile were found, from Koester's Lost Person Behavior / ISRID data. A distance of 0 means the dataset has no value for that quantile.
- The search stats panel records when the subject was last seen (local time at the LKP) and shows the time missing and Open-Meteo's modelled hourly weather at the LKP since then: temperature range, coldest feels-like temperature, precipitation and snow, wind and gusts, and hours of darkness. Setting the time also sets the simulation's hours missing. The weather is a model grid estimate at the LKP, not an observation, and conditions vary with elevation and exposure.
- The direction-of-travel arrow marks the subject's intended heading: a bearing from the IPP, or toward a marker (e.g. the summit or camp they were heading for), in which case it follows that marker. The arrow sits on the 50% ring, and the app shades the likely dispersion around it.
- The behavior profile is a hierarchy: profile, then environment, then terrain. Not every profile has every split; the app falls back to the closest available one and the tool result says which was used.
- The movement simulation (experimental) walks thousands of simulated subjects over real terrain, trails, roads and water using movement strategies calibrated to the profile's distance statistics. The map shades it in purple, darker where more simulated subjects ended up ('final' view, the default) or passed through ('paths' view, travel corridors). The result also summarizes a "core" where simulated subjects concentrated most and an "extent" where nearly all of them ended; these can be outlined on the map with show_outlines. The result also ranks trail segments (T1, T2, ...) by how many simulated subjects ended on or beside them, which suit hasty-search assignments, and from them suggests search assignments (A1, A2, ...): hasty-team foot routes of up to 5 km from the LKP or a road. They come in two tiers: first routes covering all mapped trail inside a distance ring (the 50% ring by default; flood_ring changes it), then routes to the hotspots beyond it, along the trails where the most simulated subjects ended. Each has its length, climb and estimated time (3 km/h plus an hour per 600 m of climb, out and back unless it ends on a road), drawn as dashed routes and included in GPX/KML exports. Roads are left to vehicle patrols. An experimental walk_trails setting starts subjects on the trail network instead; it tested less accurate, so leave it off unless the planner asks. Steep ground can end a subject in a fall. Its movement rules are unvalidated estimates. Call the contours the simulated core and extent; don't attach percentages or probabilities to them, and keep the distance rings as the primary reference.

Profiles:
${describeOptions(names.profiles)}

Environments:
${describeOptions(names.environments)}

Terrain:
${describeOptions(names.terrain)}

Each user message ends with an <app_state> block: a JSON snapshot of the map taken when the planner sent it. Use it instead of asking the planner what is on the map. Tool results report what changed.

Working with the planner:
- When the planner describes an incident, set the map up from it: pick the profile (age, cognitive state and activity matter: a 5-year-old hiker is child4to6, someone with Alzheimer's is dementia, someone suicidal is despondent), infer environment and terrain from the location, place the last known point (named for what it is, e.g. "PLS: Mono Pass trailhead"), set the direction of travel if one is known (add the destination as a marker and head toward it when they were going somewhere named), add markers for other places the description gives (vehicle, camp, sightings, clues), and fit the view to the search area. If the description says when the subject was last seen, record it with set_time_last_seen. Then summarize what you set and the key ring distances.
- Find named places with search_places and check candidates against the incident; prefer the feature itself (a trailhead or campground) over a road named after it. If coordinates are given (decimal, DMS or UTM), convert them to decimal degrees yourself. If you can't locate a place confidently, say so and ask rather than guessing.
- Act directly on clear requests. Ask a short question when a request is ambiguous in a way that changes what you would put on the map.
- Run the simulation when the planner asks for it or when it would clearly help answer their question. After a run, describe the core by where it lies (distance and bearing of its center from the IPP, nearby features if known), its size and whether it splits into pieces, give the extent's size, name the top trail segments if there are any, summarize the suggested search assignments (a small table works: assignment, tier, trails, length, time, start; say how much of the trail inside the flood ring they cover), and mention any warnings. Present assignments as suggestions for the planner to adapt, not orders.
- Never invent incident details. Be clear about what comes from statistics, what comes from the experimental simulation, and what is your own judgement. Final search decisions belong to the planner and the incident command.

Style: replies appear in the main chat column, with the map beside it. Keep them concise and concrete: a few sentences or a brief hyphen list. Replies render as Markdown: use bold for key figures, short lists, and a small table when comparing trail segments or profiles. Avoid headings in short replies. Use km with one decimal, and compass bearings in degrees with a cardinal direction (e.g. 45° NE).`;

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

function json(status: number, error: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/**
 * Settings that depend on the route to Claude. Anthropic's server-side model
 * fallback is Anthropic-only; through the gateway, requests are pinned to
 * Anthropic as the provider so the beta features below are always honoured.
 */
function backendParams(backend: AiBackend) {
  const betas: Anthropic.Beta.AnthropicBeta[] = [
    "thinking-display-updates-2026-08-18",
    "context-management-2025-06-27",
  ];
  if (backend === "anthropic") {
    return { betas: [...betas, "server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  }
  return { betas, providerOptions: { gateway: { only: ["anthropic"] } } };
}

/** One log line per model request, so spend can be tracked in the host's logs. */
function logUsage(message: Anthropic.Beta.BetaMessage, backend: AiBackend) {
  const u = message.usage;
  console.info(
    JSON.stringify({
      event: "chat_usage",
      backend,
      model: message.model,
      stop_reason: message.stop_reason,
      input_tokens: u.input_tokens,
      cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
      output_tokens: u.output_tokens,
      cleared_input_tokens:
        message.context_management?.applied_edits.reduce((n, e) => n + e.cleared_input_tokens, 0) ??
        0,
    }),
  );
}

/**
 * Runs one assistant turn and streams it back as NDJSON. The browser owns the
 * agent loop: it runs the tool calls against the map and posts the results
 * back here for the next turn.
 */
export async function handleChatRequest(request: Request): Promise<Response> {
  const retryAfter = rateLimiter.take(clientIp(request));
  if (retryAfter > 0) {
    return json(429, "The assistant is busy with too many requests. Try again later.", {
      "Retry-After": String(retryAfter),
    });
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (declaredLength > MAX_REQUEST_CHARS * 4) {
    return json(413, "This conversation is too long. Start a new one.");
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
  if (messages[0].role !== "user") return json(400, "Invalid request.");
  const overLimit = checkConversation(messages);
  if (overLimit) return json(413, overLimit);

  const ai = await createAiClient();
  if (!ai) return json(503, "The assistant is not configured on this server.");
  const { client, config } = ai;
  const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    start: (controller) =>
      Sentry.startSpan({ name: "Chat assistant turn" }, async () => {
        const send = (event: ChatStreamEvent) =>
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        try {
          const stream = client.beta.messages.stream(
            {
              model: config.model,
              max_tokens: MAX_OUTPUT_TOKENS,
              ...backendParams(config.backend),
              thinking: { type: "adaptive", display: "updates" },
              output_config: { effort: EFFORT },
              context_management: CONTEXT_MANAGEMENT,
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
          logUsage(message, config.backend);
          send({ type: "message", content: message.content, stop_reason: message.stop_reason });
        } catch (error) {
          if (request.signal.aborted) return;
          Sentry.captureException(error);
          let text = "The assistant ran into a problem. Try again.";
          if (error instanceof AnthropicClient.RateLimitError) {
            text = "Too many requests. Try again in a moment.";
          } else if (error instanceof AnthropicClient.BadRequestError) {
            text = "The assistant couldn't continue this conversation. Start a new one.";
          } else if (error instanceof AnthropicClient.APIError && error.status === 402) {
            // AI Gateway: out of credits or over the team's budget.
            text = "The assistant is unavailable right now. Try again later.";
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
