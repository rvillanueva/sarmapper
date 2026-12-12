// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";

const exporter = new InMemorySpanExporter();
const processorOptions = vi.fn();

// Stands in for Langfuse's processor: keeps the spans it would have sent.
vi.mock("@langfuse/otel", () => ({
  LangfuseSpanProcessor: class extends SimpleSpanProcessor {
    constructor(options: unknown) {
      super(exporter);
      processorOptions(options);
    }
  },
}));

const { handleChatRequest } = await import("./chatAgent");
const { langfuseTracing } = await import("./langfuse");

const reply = [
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
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Rings set." } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } },
  { type: "message_stop" },
]
  .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  .join("");

function stubEnv(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

afterEach(() => {
  exporter.reset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Runs first: the tracer provider is created once per server instance.
describe("chat turns with Langfuse configured", () => {
  it("exports the prompt and the reply", async () => {
    stubEnv({
      AI_GATEWAY_API_KEY: "gw-key",
      ANTHROPIC_API_KEY: "",
      VERCEL: "",
      LANGFUSE_PUBLIC_KEY: "pk-lf-1",
      LANGFUSE_SECRET_KEY: "sk-lf-1",
      LANGFUSE_BASE_URL: "https://us.cloud.langfuse.com",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(reply, { headers: { "content-type": "text/event-stream" } })),
    );
    vi.spyOn(console, "info").mockImplementation(() => {});

    const response = await handleChatRequest(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "x-forwarded-for": "10.1.0.1" },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Lost hiker at Bear Lake trailhead" }],
        }),
      }),
    );
    await response.text();

    expect(processorOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: "pk-lf-1",
        secretKey: "sk-lf-1",
        baseUrl: "https://us.cloud.langfuse.com",
      }),
    );
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    const attributes = spans[0].attributes;
    expect(attributes["gen_ai.request.model"]).toBe("anthropic/claude-sonnet-5.5");
    expect(String(attributes["gen_ai.input.messages"])).toContain("Bear Lake trailhead");
    expect(String(attributes["gen_ai.output.messages"])).toContain("Rings set.");
    expect(String(attributes["gen_ai.system_instructions"])).toContain("SARMapper");
  });
});

describe("langfuseTracing", () => {
  it("is off without Langfuse keys", async () => {
    expect(await langfuseTracing({ LANGFUSE_PUBLIC_KEY: "pk-lf-1" })).toBeNull();
  });

  it("can be limited to metadata", async () => {
    const tracing = await langfuseTracing({
      LANGFUSE_PUBLIC_KEY: "pk-lf-1",
      LANGFUSE_SECRET_KEY: "sk-lf-1",
      ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE: "metadata_only",
    });
    expect(tracing?.openTelemetry.traces).toMatchObject({ contentMode: "metadata_only" });
  });
});
