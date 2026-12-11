// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AI_GATEWAY_BASE_URL, createAiClient, resolveAiConfig } from "./aiClient";

describe("resolveAiConfig", () => {
  it("prefers an AI Gateway key over everything else", () => {
    const config = resolveAiConfig(
      { AI_GATEWAY_API_KEY: "gw", ANTHROPIC_API_KEY: "sk", VERCEL_OIDC_TOKEN: "oidc" },
      true,
    );
    expect(config).toEqual({
      backend: "gateway",
      model: "anthropic/claude-sonnet-5.5",
      credential: { kind: "key", apiKey: "gw" },
    });
  });

  it("uses the Vercel OIDC token on Vercel, even with a direct key set", () => {
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: "sk" }, true)).toMatchObject({
      backend: "gateway",
      credential: { kind: "oidc" },
    });
    expect(resolveAiConfig({ VERCEL_OIDC_TOKEN: "oidc" }, false)?.backend).toBe("gateway");
  });

  it("falls back to Anthropic directly with its own model ID", () => {
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: "sk" }, false)).toEqual({
      backend: "anthropic",
      model: "claude-sonnet-5-5",
      credential: { kind: "key", apiKey: "sk" },
    });
  });

  it("honours CHAT_MODEL", () => {
    expect(resolveAiConfig({ AI_GATEWAY_API_KEY: "gw", CHAT_MODEL: "x/y" }, false)?.model).toBe(
      "x/y",
    );
  });

  it("returns null without credentials", () => {
    expect(resolveAiConfig({}, false)).toBeNull();
  });
});

describe("createAiClient", () => {
  it("points the client at the gateway with the gateway key", async () => {
    const ai = await createAiClient({ AI_GATEWAY_API_KEY: "gw" });
    expect(ai?.client.baseURL).toBe(AI_GATEWAY_BASE_URL);
    expect(ai?.client.apiKey).toBe("gw");
  });

  it("uses Anthropic's API with a direct key", async () => {
    const ai = await createAiClient({ ANTHROPIC_API_KEY: "sk" });
    expect(ai?.client.baseURL).toBe("https://api.anthropic.com");
  });

  it("falls back to a direct key when no OIDC token can be read", async () => {
    const ai = await createAiClient({ VERCEL: "1", ANTHROPIC_API_KEY: "sk" });
    expect(ai?.config.backend).toBe("anthropic");
  });
});
