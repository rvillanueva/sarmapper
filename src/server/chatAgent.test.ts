// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleChatRequest } from "./chatAgent";

const sse = (events: object[]) =>
  events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join("");

const reply = sse([
  {
    type: "message_start",
    message: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "anthropic/claude-sonnet-5.5",
      content: [],
      stop_reason: null,
      usage: { input_tokens: 10, output_tokens: 0 },
    },
  },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
  { type: "message_stop" },
]);

function chat(ip: string) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
    body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] }),
  });
}

async function run(env: Record<string, string>, ip: string) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const fetchMock = vi.fn(
    async (..._args: [RequestInfo | URL, RequestInit?]) =>
      new Response(reply, { headers: { "content-type": "text/event-stream" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "info").mockImplementation(() => {});
  const response = await handleChatRequest(chat(ip));
  const lines = (await response.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const [url, init] = fetchMock.mock.calls[0];
  const headers = new Headers(init?.headers);
  return { url: String(url), headers, body: JSON.parse(String(init?.body)), lines };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("handleChatRequest", () => {
  it("sends turns through the Vercel AI Gateway", async () => {
    const { url, headers, body, lines } = await run(
      { AI_GATEWAY_API_KEY: "gw-key", ANTHROPIC_API_KEY: "", VERCEL: "" },
      "10.0.0.1",
    );
    expect(url).toMatch(/^https:\/\/ai-gateway\.vercel\.sh\/v1\/messages\b/);
    expect(headers.get("authorization")).toBe("Bearer gw-key");
    expect(headers.get("anthropic-beta")).toContain("context-management-2025-06-27");
    expect(headers.get("anthropic-beta")).not.toContain("server-side-fallback");
    expect(body.model).toBe("anthropic/claude-sonnet-5.5");
    expect(body.fallbacks).toBeUndefined();
    expect(body.providerOptions).toEqual({ gateway: { only: ["anthropic"] } });
    expect(lines).toContainEqual({ type: "text", text: "Hi" });
    expect(lines.at(-1)).toMatchObject({ type: "message", stop_reason: "end_turn" });
  });

  it("calls Anthropic directly with only an Anthropic key", async () => {
    const { url, headers, body } = await run(
      { AI_GATEWAY_API_KEY: "", ANTHROPIC_API_KEY: "sk-direct", VERCEL: "" },
      "10.0.0.2",
    );
    expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages\b/);
    expect(headers.get("authorization")).toBe("Bearer sk-direct");
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.fallbacks).toBe("default");
    expect(body.providerOptions).toBeUndefined();
  });

  it("reports when no credentials are configured", async () => {
    for (const k of ["AI_GATEWAY_API_KEY", "ANTHROPIC_API_KEY", "VERCEL", "VERCEL_OIDC_TOKEN"]) {
      vi.stubEnv(k, "");
    }
    const response = await handleChatRequest(chat("10.0.0.3"));
    expect(response.status).toBe(503);
  });
});
