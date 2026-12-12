"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, Sparkles } from "lucide-react";
import { useChatStore, type ChatItem } from "../store/chatStore";
import Composer from "./Composer";
import { MAX_PROMPT_CHARS } from "../chat/limits";
import { useAppStore } from "../store/appStore";
import Markdown from "./Markdown";

const SUGGESTIONS = [
  "Fit the map to the search area.",
  "Run the simulation and tell me where subjects clustered.",
  "Show satellite imagery and zoom in on the simulated core area.",
];

/** Offered beside a map set up by hand, before the assistant is used. */
export const START_SUGGESTIONS = [
  "What do these rings mean for this subject?",
  "Run the simulation and show where subjects clustered.",
  "Fit the map to the search area.",
];

type ToolItem = Extract<ChatItem, { kind: "tool" }>;
type Block = ChatItem | { id: string; kind: "tools"; tools: ToolItem[] };

/** Folds each run of consecutive tool calls into one block. */
function toBlocks(items: ChatItem[]): Block[] {
  const blocks: Block[] = [];
  for (const item of items) {
    const prev = blocks[blocks.length - 1];
    if (item.kind !== "tool") blocks.push(item);
    else if (prev?.kind === "tools") prev.tools.push(item);
    else blocks.push({ id: item.id, kind: "tools", tools: [item] });
  }
  return blocks;
}

function StatusIcon({ status }: { status: ToolItem["status"] }) {
  if (status === "running") {
    return <span className="soft-pulse block h-[7px] w-[7px] rounded-full bg-orange-brand" />;
  }
  if (status === "error") {
    return <CircleAlert size={13} strokeWidth={2} className="pop-in text-orange-brand" />;
  }
  return <Check size={13} strokeWidth={2.25} className="pop-in text-slate-warm" />;
}

function ToolLine({ tool, entering = true }: { tool: ToolItem; entering?: boolean }) {
  const running = tool.status === "running";
  return (
    <div
      className={`flex min-w-0 items-center gap-2 text-[13px] leading-snug ${entering ? "step-in" : ""}`}
      title={tool.summary}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        <StatusIcon status={tool.status} />
      </span>
      <span className={`shrink-0 font-medium ${running ? "text-shimmer" : "text-charcoal"}`}>
        {tool.label}
      </span>
      {tool.summary && (
        <span
          className={`min-w-0 truncate ${tool.status === "error" ? "text-orange-brand" : "text-warm-gray"}`}
        >
          {tool.summary}
        </span>
      )}
    </div>
  );
}

/**
 * A run of tool calls on one line: only the latest step shows, and the
 * step count opens the full list.
 */
function ToolRun({ tools }: { tools: ToolItem[] }) {
  const [open, setOpen] = useState(false);
  const last = tools[tools.length - 1];
  const errors = tools.filter((t) => t.status === "error").length;
  return (
    <div>
      <div className="flex items-center gap-2">
        {/* Keyed by step so each new step slides in. */}
        {!open && (
          <div className="min-w-0" key={last.id}>
            <ToolLine tool={last} />
          </div>
        )}
        {tools.length > 1 && (
          <button
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="flex shrink-0 items-center gap-0.5 rounded px-1 text-[12px] text-warm-gray hover:text-charcoal hover:bg-silver-light cursor-pointer transition-colors"
          >
            {tools.length} steps{errors > 0 && `, ${errors} failed`}
            <ChevronRight
              size={12}
              className={`transition-transform duration-200 ${open ? "rotate-90" : ""}`}
            />
          </button>
        )}
      </div>
      {open && (
        <div className="step-in mt-1.5 ml-[7px] space-y-1 border-l border-rule-med pl-3.5">
          {tools.map((t) => (
            <ToolLine key={t.id} tool={t} entering={false} />
          ))}
        </div>
      )}
    </div>
  );
}

function Item({ item }: { item: Block }) {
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
        <Markdown text={item.text} />
      );
    case "progress":
      return (
        <div className="text-[13px] leading-snug text-slate-warm italic whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "tool":
      return <ToolLine tool={item} />;
    case "tools":
      return <ToolRun tools={item.tools} />;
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
  const hasIpp = useAppStore((s) => s.ippId !== null);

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

  const blocks = useMemo(() => toBlocks(items), [items]);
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
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pt-6 pb-4">
          {items.length === 0 ? (
            <div className="step-in">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-slate-warm">
                <Sparkles size={13} strokeWidth={1.75} className="text-orange-brand" />
                Assistant
              </div>
              {hasIpp ? (
                <>
                  <p className="mt-2 mb-0 text-[15px] text-ink leading-relaxed">
                    Drag the planning point to where the subject was last seen. The rings show
                    how far from it similar subjects have been found. Tell me about the subject
                    and I&apos;ll match the profile, or ask about the search.
                  </p>
                  <div className="mt-4 flex flex-col items-start gap-1.5">
                    {START_SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        onClick={() => submit(s)}
                        className="rounded-xl border border-rule-strong px-3 py-1.5 text-left text-[13px] leading-snug text-charcoal hover:bg-snow hover:border-aluminum cursor-pointer transition-colors"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-2 mb-0 text-[15px] text-ink leading-relaxed">
                    Describe who&apos;s missing and where they were last seen, and I&apos;ll set
                    up the map.
                  </p>
                  <h2 className="mt-6 mb-0 text-[12px] font-medium text-slate-warm">
                    Or set up the map yourself
                  </h2>
                  <ol className="mt-2 mb-0 pl-5 list-decimal space-y-1 text-[13px] text-charcoal leading-relaxed marker:text-warm-gray">
                    <li>Find the area with the Search box on the map.</li>
                    <li>
                      Right-click the map (long-press on a phone) and choose{" "}
                      <strong className="font-medium text-ink">Place IPP / LKP here</strong>{" "}
                      where the subject was last seen. Any marker under{" "}
                      <strong className="font-medium text-ink">Map objects</strong> can be made the IPP too.
                    </li>
                    <li>
                      Do the same with{" "}
                      <strong className="font-medium text-ink">Set direction of travel here</strong>{" "}
                      if you know which way they went.
                    </li>
                    <li>
                      Choose the subject profile from the profile badge at the bottom right of
                      the map.
                    </li>
                  </ol>
                </>
              )}
            </div>
          ) : (
            <div>
              {blocks.map((block, i) => (
                <div
                  key={block.id}
                  className={i === 0 ? "" : block.kind === "tools" || blocks[i - 1]?.kind === "tools" ? "mt-3.5" : "mt-5"}
                >
                  <Item item={block} />
                </div>
              ))}
              {!busy && last?.kind === "assistant" && (
                <div className="step-in mt-4 flex flex-col items-start gap-1.5">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => submit(s)}
                      className="rounded-xl border border-rule-strong px-3 py-1.5 text-left text-[13px] leading-snug text-charcoal hover:bg-snow hover:border-aluminum cursor-pointer transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {showWorking && (
                <div className="step-in mt-3.5 flex items-center gap-2 text-[13px]">
                  <span className="flex h-4 w-4 items-center justify-center">
                    <span className="soft-pulse block h-[7px] w-[7px] rounded-full bg-orange-brand" />
                  </span>
                  <span className="text-shimmer font-medium">
                    {status === "acting" ? "Working…" : "Thinking…"}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 bg-white">
        <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pb-4">
          <Composer
            id="chat-input"
            maxLength={MAX_PROMPT_CHARS}
            ref={inputRef}
            label="Message the assistant"
            value={draft}
            onChange={setDraft}
            onSubmit={() => submit()}
            onStop={stop}
            busy={busy}
            placeholder={
              busy ? "Working…" : items.length ? "Reply to the assistant…" : "Describe who's missing…"
            }
          />
          <p className="mt-2 mb-0 text-center text-[11px] text-warm-gray">
            AI can make mistakes. Check marker positions and profiles before relying on them.
          </p>
        </div>
      </div>
    </section>
  );
}
