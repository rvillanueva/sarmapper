import { create } from "zustand";
import type Anthropic from "@anthropic-ai/sdk";
import { getAppSnapshot } from "../chat/appState";
import { executeTool } from "../chat/executeTool";
import { isToolName, TOOL_LABELS } from "../chat/tools";
import type { ChatStreamEvent } from "../server/chatAgent";
import { MAX_PROMPT_CHARS, MAX_TOOL_ROUNDS, MAX_USER_PROMPTS } from "../chat/limits";
import { useSimulationStore } from "./simulationStore";

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentBlock = Anthropic.Beta.BetaContentBlock;

/** Model requests per user message before the assistant has to hand back (server enforces it too). */
const MAX_TURNS = MAX_TOOL_ROUNDS;

export type ChatItem =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string }
  | { id: string; kind: "progress"; text: string }
  | {
      id: string;
      kind: "tool";
      name: string;
      label: string;
      status: "running" | "done" | "error";
      summary?: string;
    }
  | { id: string; kind: "error"; text: string };

type ChatStatus = "idle" | "thinking" | "acting";

interface ChatState {
  /** Conversation as sent to the Messages API, assistant turns kept verbatim. */
  history: MessageParam[];
  /** What the sidebar shows. */
  items: ChatItem[];
  status: ChatStatus;
  send: (text: string) => Promise<void>;
  stop: () => void;
  reset: () => void;
  /** Loads a saved conversation (when a project opens). */
  hydrate: (history: MessageParam[], items: ChatItem[]) => void;
}

let nextId = 0;
// Unique across page loads, since saved conversations are restored.
const session = Math.random().toString(36).slice(2, 8);
const id = () => `c${session}${++nextId}`;
let controller: AbortController | null = null;

class StreamError extends Error {}

async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as ChatStreamEvent;
    }
    if (done) return;
  }
}

export const useChatStore = create<ChatState>((set, get) => {
  const push = (item: ChatItem) => set((s) => ({ items: [...s.items, item] }));
  const update = (itemId: string, patch: Partial<ChatItem>) =>
    set((s) => ({
      items: s.items.map((it) => (it.id === itemId ? ({ ...it, ...patch } as ChatItem) : it)),
    }));
  const appendText = (kind: "assistant" | "progress", itemId: string, text: string) =>
    set((s) => {
      const exists = s.items.some((it) => it.id === itemId);
      if (!exists) return { items: [...s.items, { id: itemId, kind, text }] };
      return {
        items: s.items.map((it) =>
          it.id === itemId && it.kind === kind ? { ...it, text: it.text + text } : it,
        ),
      };
    });
  const appendHistory = (message: MessageParam) =>
    set((s) => ({ history: [...s.history, message] }));

  /** Streams one assistant turn, updating the sidebar as text arrives. */
  async function runTurn(signal: AbortSignal) {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: get().history }),
      signal,
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => null);
      throw new StreamError(data?.error ?? `The assistant is unavailable (${res.status}).`);
    }
    const textId = id();
    let progressId = id();
    let final: { content: ContentBlock[]; stop_reason: string | null } | null = null;
    for await (const event of readNdjson(res.body)) {
      switch (event.type) {
        case "text":
          appendText("assistant", textId, event.text);
          break;
        case "progress":
          appendText("progress", progressId, event.text);
          break;
        case "tool_use_start":
          // Start a fresh progress note after each tool call.
          progressId = id();
          set({ status: "acting" });
          break;
        case "message":
          final = { content: event.content, stop_reason: event.stop_reason };
          break;
        case "error":
          throw new StreamError(event.error);
      }
    }
    if (!final) throw new StreamError("The response was cut off. Try again.");
    return final;
  }

  return {
    history: [],
    items: [],
    status: "idle",

    send: async (text) => {
      const trimmed = text.trim();
      if (!trimmed || get().status !== "idle") return;
      if (get().items.filter((it) => it.kind === "user").length >= MAX_USER_PROMPTS) {
        push({
          id: id(),
          kind: "error",
          text: "This conversation has reached its message limit. Start a new one.",
        });
        return;
      }
      if (trimmed.length > MAX_PROMPT_CHARS) {
        push({
          id: id(),
          kind: "error",
          text: `Messages are limited to ${MAX_PROMPT_CHARS.toLocaleString("en-US")} characters.`,
        });
        return;
      }
      controller = new AbortController();
      const { signal } = controller;
      const startLength = get().history.length;

      push({ id: id(), kind: "user", text: trimmed });
      appendHistory({
        role: "user",
        content: [
          { type: "text", text: trimmed },
          { type: "text", text: `<app_state>${JSON.stringify(getAppSnapshot())}</app_state>` },
        ],
      });
      set({ status: "thinking" });

      try {
        for (let turn = 0; turn < MAX_TURNS; turn++) {
          const { content, stop_reason } = await runTurn(signal);

          if (stop_reason === "refusal") {
            // Drop the refused exchange so the conversation can carry on.
            set((s) => ({ history: s.history.slice(0, startLength) }));
            push({ id: id(), kind: "error", text: "The assistant can't help with that request." });
            return;
          }
          // Pass the turn back unchanged, thinking blocks included.
          appendHistory({ role: "assistant", content });

          if (stop_reason === "max_tokens") {
            push({ id: id(), kind: "error", text: "The reply was too long and got cut off." });
          }
          const toolUses = content.filter(
            (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
          );
          if (stop_reason !== "tool_use" || toolUses.length === 0) return;

          set({ status: "acting" });
          const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const block of toolUses) {
            if (signal.aborted) {
              results.push({
                type: "tool_result",
                tool_use_id: block.id,
                content: "Stopped by the user before this ran.",
                is_error: true,
              });
              continue;
            }
            const itemId = id();
            push({
              id: itemId,
              kind: "tool",
              name: block.name,
              label: isToolName(block.name) ? TOOL_LABELS[block.name] : block.name,
              status: "running",
            });
            // Sequential on purpose: later calls often depend on earlier ones.
            const outcome = await executeTool(block.name, block.input);
            update(itemId, { status: outcome.isError ? "error" : "done", summary: outcome.summary });
            results.push({
              type: "tool_result",
              tool_use_id: block.id,
              content: outcome.content,
              is_error: outcome.isError,
            });
          }
          appendHistory({ role: "user", content: results });
          if (signal.aborted) return;
          set({ status: "thinking" });
        }
        push({
          id: id(),
          kind: "error",
          text: "Stopped after many steps. Send a message to let the assistant continue.",
        });
      } catch (error) {
        if (signal.aborted) return;
        push({
          id: id(),
          kind: "error",
          text:
            error instanceof StreamError
              ? error.message
              : "Couldn't reach the assistant. Check your connection and try again.",
        });
      } finally {
        controller = null;
        set({ status: "idle" });
      }
    },

    stop: () => {
      controller?.abort();
      if (useSimulationStore.getState().status === "running") useSimulationStore.getState().cancel();
    },

    reset: () => {
      get().stop();
      set({ history: [], items: [], status: "idle" });
    },

    hydrate: (history, items) => {
      // A tool still "running" when the page closed never finished.
      const settled = items.map((it) =>
        it.kind === "tool" && it.status === "running"
          ? { ...it, status: "error" as const, summary: "Interrupted" }
          : it,
      );
      // Likewise, tool calls the page closed on still need results, or the
      // next request would be rejected.
      const last = history[history.length - 1];
      const pending =
        last?.role === "assistant" && Array.isArray(last.content)
          ? last.content.filter((b) => b.type === "tool_use")
          : [];
      const repaired: MessageParam[] = pending.length
        ? [
            ...history,
            {
              role: "user",
              content: pending.map((b) => ({
                type: "tool_result" as const,
                tool_use_id: (b as Anthropic.Beta.BetaToolUseBlockParam).id,
                content: "Interrupted: the page was closed before this ran.",
                is_error: true,
              })),
            },
          ]
        : history;
      set({ history: repaired, items: settled, status: "idle" });
    },
  };
});
