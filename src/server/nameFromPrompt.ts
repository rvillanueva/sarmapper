"use server";

import * as Sentry from "@sentry/nextjs";
import { createAiClient, type AiBackend } from "./aiClient";

const SYSTEM_PROMPT = `You name search and rescue missions for a SAR planning app. Given the incident description a planner typed, reply with the name a SAR team would use for this search: the recognizable feature or area it centers on, such as a trail, peak, lake, canyon, drainage, campground or trailhead. Examples: "Mt Whitney Trail", "Mirror Lake", "Tenaya Canyon", "Tuolumne Meadows".

- Use the most specific place in the description that the search centers on, as a team would say it. It is often not the nearest town.
- Add the park or forest only when the place alone would be obscure or ambiguous, abbreviated when common (NP, NF): "Spencer Butte, Gifford Pinchot NF".
- If the description gives only coordinates or no place, name the area it does give, however broad.
- 2 to 5 words. No subject details, dates or the word "search".

Reply with the name only. If there is nothing to name it after, reply with an empty line.`;

/** First line, without quotes or trailing punctuation; null if unusable. */
function cleanName(text: string): string | null {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  const name = line.replace(/^["'“”‘’]+|["'“”‘’.]+$/g, "").trim();
  return name && name.length <= 60 ? name : null;
}

/** Refusal fallbacks direct; through the gateway, pinned to Anthropic as in the chat. */
function backendParams(backend: AiBackend) {
  if (backend === "anthropic") {
    return { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  }
  return { providerOptions: { gateway: { only: ["anthropic"] } } };
}

/** Names a search from its first message, the way a SAR team would. */
export async function nameFromPrompt(prompt: unknown): Promise<string | null> {
  if (typeof prompt !== "string" || !prompt.trim()) return null;
  return Sentry.startSpan({ name: "Naming search from its prompt" }, async () => {
    try {
      const ai = await createAiClient();
      if (!ai) return null;
      const { client, config } = ai;
      const response = await client.beta.messages.create(
        {
          model: config.model,
          max_tokens: 2000,
          ...backendParams(config.backend),
          output_config: { effort: "low" },
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: `<incident>${prompt.slice(0, 4000)}</incident>` }],
        },
        { timeout: 20_000 },
      );
      if (response.stop_reason !== "end_turn") return null;
      const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      return cleanName(text);
    } catch (error) {
      Sentry.captureException(error);
      return null;
    }
  });
}
