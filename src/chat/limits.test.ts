import type Anthropic from "@anthropic-ai/sdk";
import {
  checkConversation,
  clientIp,
  MAX_BLOCK_CHARS,
  MAX_PROMPT_CHARS,
  MAX_TOOL_ROUNDS,
  MAX_USER_PROMPTS,
  RateLimiter,
} from "./limits";

type MessageParam = Anthropic.Beta.BetaMessageParam;

const prompt = (text = "hello"): MessageParam => ({
  role: "user",
  content: [
    { type: "text", text },
    { type: "text", text: "<app_state>{}</app_state>" },
  ],
});
const toolCall: MessageParam = {
  role: "assistant",
  content: [{ type: "tool_use", id: "t", name: "fit_view", input: {} }],
};
const toolResult = (content = "ok"): MessageParam => ({
  role: "user",
  content: [{ type: "tool_result", tool_use_id: "t", content }],
});
const reply: MessageParam = { role: "assistant", content: [{ type: "text", text: "Done." }] };

describe("checkConversation", () => {
  it("accepts a normal conversation", () => {
    expect(checkConversation([prompt(), toolCall, toolResult(), reply, prompt()])).toBeNull();
  });

  it("limits typed prompts but not tool rounds", () => {
    const ok = Array.from({ length: MAX_USER_PROMPTS }, () => [prompt(), reply]).flat();
    expect(checkConversation(ok.slice(0, -1))).toBeNull();
    expect(checkConversation([...ok, prompt()])).toMatch(/message limit/);
  });

  it("limits tool rounds per prompt", () => {
    const rounds = (n: number) => Array.from({ length: n }, () => [toolCall, toolResult()]).flat();
    expect(checkConversation([prompt(), ...rounds(MAX_TOOL_ROUNDS - 1)])).toBeNull();
    expect(checkConversation([prompt(), ...rounds(MAX_TOOL_ROUNDS)])).toMatch(/too many steps/);
    // A new prompt resets the count.
    expect(checkConversation([prompt(), ...rounds(MAX_TOOL_ROUNDS), reply, prompt()])).toBeNull();
  });

  it("limits prompt length and oversized blocks", () => {
    expect(checkConversation([prompt("x".repeat(MAX_PROMPT_CHARS))])).toBeNull();
    expect(checkConversation([prompt("x".repeat(MAX_PROMPT_CHARS + 1))])).toMatch(/limited/);
    expect(
      checkConversation([prompt(), toolCall, toolResult("x".repeat(MAX_BLOCK_CHARS + 1))]),
    ).toMatch(/too large/);
  });
});

describe("RateLimiter", () => {
  it("enforces each window and frees up over time", () => {
    let now = 0;
    const limiter = new RateLimiter(
      [
        { windowMs: 1_000, max: 2 },
        { windowMs: 10_000, max: 3 },
      ],
      () => now,
    );
    expect(limiter.take("a")).toBe(0);
    expect(limiter.take("a")).toBe(0);
    expect(limiter.take("a")).toBe(1);
    expect(limiter.take("b")).toBe(0);
    now = 1_000;
    expect(limiter.take("a")).toBe(0);
    expect(limiter.take("a")).toBeGreaterThan(1);
    now = 10_000;
    expect(limiter.take("a")).toBe(0);
  });
});

describe("clientIp", () => {
  it("uses the first forwarded address", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } });
    expect(clientIp(req)).toBe("1.2.3.4");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});
