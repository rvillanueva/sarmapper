import type { OpenTelemetryOptions } from "@anthropic-ai/sdk";
import type { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";

/**
 * Langfuse tracing of the assistant's Claude calls. The Anthropic SDK emits an
 * OpenTelemetry span per API call; in content mode the span carries the
 * system prompt, the messages sent and the model's reply, so each turn can be
 * read in Langfuse. (AI Gateway keeps only metadata, never call content.)
 *
 * The spans go to a tracer provider of their own, not the global one Sentry
 * registers, so prompts and replies reach Langfuse only, never Better Stack.
 * On when LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are set; LANGFUSE_BASE_URL
 * picks the region or a self-hosted instance (default: Langfuse Cloud EU).
 */

type Env = Record<string, string | undefined>;

export interface ChatTracing {
  openTelemetry: OpenTelemetryOptions;
  /** Sends the spans still buffered. Call once a turn's stream has ended. */
  flush: () => Promise<void>;
}

// Langfuse accepts spans up to about 4 MB, so a long conversation stays whole.
const MAX_CONTENT_BYTES = 4_000_000;

// One provider per server instance; its processor batches spans between flushes.
let provider: Promise<BasicTracerProvider> | undefined;

async function createProvider(env: Env) {
  const [{ BasicTracerProvider }, { LangfuseSpanProcessor }] = await Promise.all([
    import("@opentelemetry/sdk-trace-base"),
    import("@langfuse/otel"),
  ]);
  return new BasicTracerProvider({
    spanProcessors: [
      new LangfuseSpanProcessor({
        publicKey: env.LANGFUSE_PUBLIC_KEY,
        secretKey: env.LANGFUSE_SECRET_KEY,
        baseUrl: env.LANGFUSE_BASE_URL,
        environment: env.LANGFUSE_TRACING_ENVIRONMENT ?? env.VERCEL_ENV,
        release: env.LANGFUSE_RELEASE ?? env.VERCEL_GIT_COMMIT_SHA,
        // Only the SDK's spans reach this provider, so export all of them.
        shouldExportSpan: () => true,
      }),
    ],
  });
}

/** The client and flush settings for Langfuse, or null when it isn't configured. */
export async function langfuseTracing(env: Env = process.env): Promise<ChatTracing | null> {
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return null;
  provider ??= createProvider(env);
  let tracerProvider: BasicTracerProvider;
  try {
    tracerProvider = await provider;
  } catch (error) {
    provider = undefined;
    console.warn("Langfuse tracing unavailable", error);
    return null;
  }
  // Prompts and replies are captured unless the SDK's own switch says metadata only.
  const contentMode =
    env.ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE === "metadata_only"
      ? "metadata_only"
      : "content";
  return {
    openTelemetry: {
      tracerProvider,
      traces: { contentMode, maxContentBytes: MAX_CONTENT_BYTES },
    },
    flush: () =>
      tracerProvider.forceFlush().catch((error) => {
        console.warn("Langfuse flush failed", error);
      }),
  };
}
