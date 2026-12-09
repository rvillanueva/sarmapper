"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  CircleAlert,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useChatStore, type ChatItem } from "../store/chatStore";
import { useUiStore } from "../store/uiStore";
import { MAX_PROMPT_CHARS } from "../chat/limits";

const SUGGESTIONS = [
  "A 9-year-old got separated from family near Mirror Lake in Yosemite Valley an hour ago, heading uphill.",
  "Switch to a hunter profile and fit the map to the search area.",
  "Run the simulation and tell me where subjects clustered.",
  "Show satellite imagery and zoom in on the top hotspot.",
];

function ToolChip({ item }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const icon =
    item.status === "running" ? (
      <LoaderCircle size={12} className="animate-spin text-slate-warm" />
    ) : item.status === "done" ? (
      <Check size={12} strokeWidth={2.25} className="text-ink" />
    ) : (
      <CircleAlert size={12} className="text-orange-brand" />
    );
  return (
    <div
      className="flex items-start gap-1.5 text-[12px] leading-snug text-charcoal"
      title={item.summary}
    >
      <span className="mt-[2px] shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="font-medium">{item.label}</span>
        {item.summary && (
          <span
            className={`ml-1.5 ${item.status === "error" ? "text-orange-brand" : "text-slate-warm"}`}
          >
            {item.summary}
          </span>
        )}
      </span>
    </div>
  );
}

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case "user":
      return (
        <div className="flex justify-end">
          <div className="max-w-[88%] rounded-lg rounded-br-sm bg-ink text-white px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words">
            {item.text}
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className="text-[13px] leading-relaxed text-ink whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "progress":
      return (
        <div className="text-[12px] leading-snug text-slate-warm italic whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "tool":
      return <ToolChip item={item} />;
    case "error":
      return (
        <div className="flex items-start gap-1.5 text-[12px] leading-snug text-orange-brand">
          <CircleAlert size={12} className="mt-[2px] shrink-0" />
          {item.text}
        </div>
      );
  }
}

export default function ChatSidebar() {
  const open = useUiStore((s) => s.chatOpen);
  const setOpen = useUiStore((s) => s.setChatOpen);
  const items = useChatStore((s) => s.items);
  const status = useChatStore((s) => s.status);
  const send = useChatStore((s) => s.send);
  const stop = useChatStore((s) => s.stop);
  const reset = useChatStore((s) => s.reset);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = status !== "idle";

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items, status]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const submit = (text = draft) => {
    if (busy || !text.trim()) return;
    setDraft("");
    send(text);
  };

  const last = items[items.length - 1];
  const showWorking =
    busy && !(last && (last.kind === "assistant" || last.kind === "progress" || (last.kind === "tool" && last.status === "running")));

  return (
    <aside
      aria-label="Assistant"
      className="absolute inset-0 z-40 flex flex-col bg-white sm:static sm:z-auto sm:w-[360px] sm:shrink-0 sm:border-l sm:border-rule"
    >
      <div className="flex items-center justify-between h-11 pl-4 pr-2 border-b border-rule shrink-0">
        <div className="flex items-center gap-1.5">
          <Sparkles size={15} strokeWidth={1.75} className="text-orange-brand" />
          <span className="text-[13px] font-semibold text-ink">Assistant</span>
        </div>
        <div className="flex items-center">
          {items.length > 0 && (
            <button
              onClick={reset}
              aria-label="New conversation"
              title="New conversation"
              className="p-1.5 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
            >
              <RotateCcw size={14} strokeWidth={1.75} />
            </button>
          )}
          <button
            onClick={() => setOpen(false)}
            aria-label="Close assistant"
            className="p-1.5 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
        {items.length === 0 ? (
          <div className="space-y-4">
            <div>
              <p className="m-0 text-[13px] text-ink leading-relaxed">
                Describe the incident or ask for a change. The assistant can place the last
                known point, set the direction of travel and subject profile, move the map,
                and run the movement simulation.
              </p>
              <p className="mt-2 mb-0 text-[12px] text-warm-gray leading-relaxed">
                AI can make mistakes. Check marker positions and profiles before relying on
                them.
              </p>
            </div>
            <div className="space-y-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => submit(s)}
                  className="block w-full text-left rounded-md border border-rule-med px-3 py-2 text-[12px] leading-snug text-charcoal hover:bg-snow hover:border-rule-strong cursor-pointer transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <Item key={item.id} item={item} />
            ))}
            {showWorking && (
              <div className="flex items-center gap-1.5 text-[12px] text-slate-warm">
                <LoaderCircle size={12} className="animate-spin" />
                {status === "acting" ? "Working…" : "Thinking…"}
              </div>
            )}
          </div>
        )}
      </div>

      <form
        className="shrink-0 border-t border-rule p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-end gap-2 rounded-lg border border-rule-strong bg-white px-3 py-2 focus-within:border-charcoal focus-within:ring-3 focus-within:ring-ink/8 transition-[border-color,box-shadow]">
          <label htmlFor="chat-input" className="sr-only">
            Message the assistant
          </label>
          <textarea
            id="chat-input"
            maxLength={MAX_PROMPT_CHARS}
            ref={inputRef}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={busy ? "Working…" : "Describe the incident or ask for a change"}
            className="flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-ink outline-none focus-visible:outline-none placeholder:text-warm-gray max-h-40"
          />
          {busy ? (
            <button
              type="button"
              onClick={stop}
              aria-label="Stop"
              className="shrink-0 flex items-center justify-center h-7 w-7 rounded-md bg-silver-light text-ink hover:bg-rule-med cursor-pointer transition-colors"
            >
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send"
              disabled={!draft.trim()}
              className="shrink-0 flex items-center justify-center h-7 w-7 rounded-md bg-ink text-white hover:bg-charcoal disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <ArrowUp size={14} strokeWidth={2.25} />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
