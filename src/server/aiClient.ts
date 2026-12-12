import type Anthropic from "@anthropic-ai/sdk";
import type { OpenTelemetryOptions } from "@anthropic-ai/sdk";

/**
 * How the assistant reaches Claude. On Vercel the requests go through the
 * Vercel AI Gateway (its Anthropic-compatible Messages API), authenticated with
 * the deployment's OIDC token, so no provider key lives in the project and
 * spend shows up in the Vercel dashboard. Elsewhere, an AI_GATEWAY_API_KEY does
 * the same; without either, an ANTHROPIC_API_KEY calls Anthropic directly.
 */

export const AI_GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh";

export type AiBackend = "gateway" | "anthropic";

/** Model IDs differ: the gateway names them provider/model with a dotted version. */
const DEFAULT_MODEL: Record<AiBackend, string> = {
  gateway: "anthropic/claude-sonnet-5.5",
  anthropic: "claude-sonnet-5-5",
};

type Env = Record<string, string | undefined>;

export interface AiConfig {
  backend: AiBackend;
  model: string;
  /** Where the API key comes from; the OIDC token is fetched per request. */
  credential: { kind: "key"; apiKey: string } | { kind: "oidc" };
}

/**
 * Picks the backend from the environment, or null if the assistant has no
 * credentials. The gateway wins whenever it can be reached: an explicit
 * AI_GATEWAY_API_KEY, else the Vercel OIDC token (present on every Vercel
 * deployment, and locally after `vercel env pull`). A direct Anthropic key is
 * the fallback for local development without a linked Vercel project.
 */
export function resolveAiConfig(env: Env, hasOidc: boolean): AiConfig | null {
  const pick = (backend: AiBackend, credential: AiConfig["credential"]): AiConfig => ({
    backend,
    model: env.CHAT_MODEL || DEFAULT_MODEL[backend],
    credential,
  });
  if (env.AI_GATEWAY_API_KEY) {
    return pick("gateway", { kind: "key", apiKey: env.AI_GATEWAY_API_KEY });
  }
  if (hasOidc || env.VERCEL_OIDC_TOKEN) return pick("gateway", { kind: "oidc" });
  if (env.ANTHROPIC_API_KEY) {
    return pick("anthropic", { kind: "key", apiKey: env.ANTHROPIC_API_KEY });
  }
  return null;
}

/** True when this invocation runs on Vercel, which hands each one an OIDC token. */
function onVercel(env: Env) {
  return Boolean(env.VERCEL);
}

/**
 * Builds the client for one request. The OIDC token is read on every request:
 * Vercel rotates it, so a token cached at startup would go stale.
 * `openTelemetry` overrides the SDK's tracing settings (see langfuse.ts).
 */
export async function createAiClient(
  env: Env = process.env,
  openTelemetry?: OpenTelemetryOptions,
): Promise<{ client: Anthropic; config: AiConfig } | null> {
  let config = resolveAiConfig(env, onVercel(env));
  if (!config) return null;

  let apiKey: string;
  if (config.credential.kind === "key") {
    apiKey = config.credential.apiKey;
  } else {
    const { getVercelOidcToken } = await import("@vercel/oidc");
    try {
      apiKey = await getVercelOidcToken();
    } catch (error) {
      // No token for this invocation: fall back to a direct key if there is one.
      config = resolveAiConfig({ ...env, VERCEL_OIDC_TOKEN: undefined }, false);
      if (config?.credential.kind !== "key") {
        console.warn("AI Gateway OIDC token unavailable", error);
        return null;
      }
      apiKey = config.credential.apiKey;
    }
  }

  const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
  const client = new AnthropicClient({
    apiKey,
    ...(openTelemetry ? { openTelemetry } : {}),
    ...(config.backend === "gateway" ? { baseURL: AI_GATEWAY_BASE_URL } : {}),
  });
  return { client, config };
}
