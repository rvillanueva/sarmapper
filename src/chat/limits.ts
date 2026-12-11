import type Anthropic from "@anthropic-ai/sdk";

/**
 * Cost guards for the public assistant. The browser owns the agent loop and
 * posts the whole conversation on every turn, so every limit here is checked
 * on the server: the client-side caps only keep honest users from hitting them.
 */

/** Messages the planner types per conversation (tool rounds don't count). */
export const MAX_USER_PROMPTS = 20;
/** Characters in one typed message. Matches the textarea maxLength. */
export const MAX_PROMPT_CHARS = 4_000;
/** Model requests (tool rounds) allowed for one typed message. */
export const MAX_TOOL_ROUNDS = 12;
/** Whole request body. Roughly 60k input tokens including thinking signatures. */
export const MAX_REQUEST_CHARS = 250_000;
/** Any single content block, e.g. one tool result or the app_state snapshot. */
export const MAX_BLOCK_CHARS = 20_000;
/** Messages in the history (each tool round adds two). */
export const MAX_MESSAGES = 120;

type MessageParam = Anthropic.Beta.BetaMessageParam;
type Block = { type: string; text?: unknown; content?: unknown };

const blocksOf = (m: MessageParam): Block[] =>
  typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Block[]);

/** A user message the planner typed, as opposed to one carrying tool results. */
function isTypedPrompt(m: MessageParam) {
  return m.role === "user" && !blocksOf(m).some((b) => b.type === "tool_result");
}

function blockChars(b: Block): number {
  if (typeof b.text === "string") return b.text.length;
  if (typeof b.content === "string") return b.content.length;
  if (Array.isArray(b.content)) return JSON.stringify(b.content).length;
  return 0;
}

/** The planner's own words in a typed prompt (the first text block; app_state follows it). */
function promptText(m: MessageParam): string {
  const first = blocksOf(m).find((b) => b.type === "text");
  return typeof first?.text === "string" ? first.text : "";
}

/** Returns a message for the planner if the conversation is over a limit, else null. */
export function checkConversation(messages: MessageParam[]): string | null {
  if (messages.length > MAX_MESSAGES) return "This conversation is too long. Start a new one.";

  let prompts = 0;
  let roundsSincePrompt = 0;
  for (const m of messages) {
    if (isTypedPrompt(m)) {
      prompts++;
      roundsSincePrompt = 0;
      if (promptText(m).length > MAX_PROMPT_CHARS) {
        return `Messages are limited to ${MAX_PROMPT_CHARS.toLocaleString("en-US")} characters.`;
      }
    } else if (m.role === "user") {
      roundsSincePrompt++;
    }
    if (m.role === "user" && blocksOf(m).some((b) => blockChars(b) > MAX_BLOCK_CHARS)) {
      return "Part of this conversation is too large. Start a new one.";
    }
  }
  if (prompts > MAX_USER_PROMPTS) {
    return "This conversation has reached its message limit. Start a new one.";
  }
  if (roundsSincePrompt >= MAX_TOOL_ROUNDS) {
    return "The assistant took too many steps. Send a message to let it continue.";
  }
  return null;
}

/**
 * Best-effort sliding-window limit per client IP. State lives in this server
 * instance's memory, so on serverless it bounds bursts rather than daily totals;
 * pair it with an AI Gateway budget (or an Anthropic workspace spend limit)
 * and, if needed, a rate-limit rule in the hosting firewall.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limits: { windowMs: number; max: number }[],
    private readonly now: () => number = Date.now,
  ) {}

  /** Records a request and returns seconds to wait if it is over a limit, else 0. */
  take(key: string): number {
    const t = this.now();
    const longest = Math.max(...this.limits.map((l) => l.windowMs));
    const recent = (this.hits.get(key) ?? []).filter((h) => t - h < longest);
    for (const { windowMs, max } of this.limits) {
      const inWindow = recent.filter((h) => t - h < windowMs);
      if (inWindow.length >= max) {
        this.hits.set(key, recent);
        return Math.max(1, Math.ceil((inWindow[0] + windowMs - t) / 1000));
      }
    }
    recent.push(t);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.prune(t, longest);
    return 0;
  }

  private prune(t: number, longest: number) {
    for (const [key, list] of this.hits) {
      if (!list.length || t - list[list.length - 1] >= longest) this.hits.delete(key);
    }
  }
}

/** Client IP as reported by the hosting proxy (Vercel overwrites x-forwarded-for). */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown";
}
