"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { useChatStore, type ChatItem } from "../store/chatStore";
import Composer from "./Composer";

const SUGGESTIONS = [
  "Fit the map to the search area.",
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
      className="flex items-start gap-2 rounded-lg border border-rule-med bg-snow px-3 py-1.5 text-[13px] leading-snug text-charcoal"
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
          <div className="max-w-[85%] rounded-2xl bg-silver-light text-ink px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">
            {item.text}
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className="text-[15px] leading-[1.65] text-ink whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "progress":
      return (
        <div className="text-[13px] leading-snug text-slate-warm italic whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "tool":
      return <ToolChip item={item} />;
    case "error":
      return (
        <div className="flex items-start gap-1.5 text-[13px] leading-snug text-orange-brand">
          <CircleAlert size={12} className="mt-[2px] shrink-0" />
          {item.text}
        </div>
      );
  }
}

export default function ChatPanel() {
  const items = useChatStore((s) => s.items);
  const status = useChatStore((s) => s.status);
  const send = useChatStore((s) => s.send);
  const stop = useChatStore((s) => s.stop);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = status !== "idle";

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items, status]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = (text = draft) => {
    if (busy || !text.trim()) return;
    setDraft("");
    send(text);
  };

  const last = items[items.length - 1];
  const showWorking =
    busy &&
    !(
      last &&
      (last.kind === "assistant" ||
        last.kind === "progress" ||
        (last.kind === "tool" && last.status === "running"))
    );

  return (
    <section aria-label="Assistant" className="flex h-full min-h-0 flex-col bg-white">
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pt-6 pb-4">
          {items.length === 0 ? (
            <div className="pt-[12vh] text-center">
              <p className="m-0 text-[15px] text-charcoal leading-relaxed">
                Describe the incident or ask for a change. The assistant can place the last
                known point, set the direction of travel and subject profile, move the map,
                and run the movement simulation.
              </p>
            </div>
          ) : (
            <div>
              {items.map((item, i) => (
                // Runs of tool calls sit close together.
                <div
                  key={item.id}
                  className={
                    i === 0 ? "" : item.kind === "tool" && items[i - 1]?.kind === "tool" ? "mt-1.5" : "mt-5"
                  }
                >
                  <Item item={item} />
                </div>
              ))}
              {showWorking && (
                <div className="mt-5 flex items-center gap-2 text-[13px] text-slate-warm">
                  <LoaderCircle size={14} className="animate-spin" />
                  {status === "acting" ? "Working…" : "Thinking…"}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 bg-white">
        <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pb-4">
          {!busy && items.length > 0 && last?.kind === "assistant" && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => submit(s)}
                  className="rounded-full border border-rule-strong px-3 py-1 text-[12px] text-charcoal hover:bg-snow hover:border-aluminum cursor-pointer transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <Composer
            id="chat-input"
            ref={inputRef}
            label="Message the assistant"
            value={draft}
            onChange={setDraft}
            onSubmit={() => submit()}
            onStop={stop}
            busy={busy}
            placeholder={busy ? "Working…" : "Reply to the assistant…"}
          />
          <p className="mt-2 mb-0 text-center text-[11px] text-warm-gray">
            AI can make mistakes. Check marker positions and profiles before relying on them.
          </p>
        </div>
      </div>
    </section>
  );
}
