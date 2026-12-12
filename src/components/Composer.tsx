"use client";

import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { ArrowUp, Square } from "lucide-react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  busy?: boolean;
  placeholder?: string;
  label: string;
  id: string;
  /** Rows shown before the box starts growing with its content. */
  minRows?: number;
  autoFocus?: boolean;
  maxLength?: number;
}

/** The rounded message box used on the home page and in a project's chat. */
const Composer = forwardRef<HTMLTextAreaElement, Props>(function Composer(
  {
    value,
    onChange,
    onSubmit,
    onStop,
    busy = false,
    placeholder,
    label,
    id,
    minRows = 1,
    autoFocus,
    maxLength,
  },
  ref,
) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLTextAreaElement);

  // Grow with the text up to the max height set in CSS, and only scroll
  // once that height is reached. Without hiding overflow below the max, a
  // fractional line height can leave a sliver to scroll, which shows a
  // scrollbar on an empty box.
  const fit = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = parseFloat(getComputedStyle(el).maxHeight) || Infinity;
    const needed = el.scrollHeight;
    el.style.height = `${Math.min(needed, max)}px`;
    el.style.overflowY = needed > max ? "auto" : "hidden";
  }, []);

  useLayoutEffect(fit, [value, fit]);

  // Rewrapping changes the height needed, so refit when the width changes
  // (the chat column can be resized).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit();
      }}
      className="rounded-2xl border border-rule-strong bg-white shadow-[0_4px_20px_-8px_rgba(26,24,22,0.12)] focus-within:border-aluminum focus-within:shadow-[0_6px_24px_-8px_rgba(26,24,22,0.18)] transition-[border-color,box-shadow]"
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        ref={inputRef}
        rows={minRows}
        autoFocus={autoFocus}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!busy) onSubmit();
          }
        }}
        placeholder={placeholder}
        className="composer-input block w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[16px] sm:text-[15px] leading-relaxed text-ink outline-none focus-visible:outline-none placeholder:text-warm-gray max-h-60 overflow-y-hidden"
      />
      <div className="flex items-center justify-end gap-2 px-3 pb-3 pt-1">
        {busy && onStop ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            className="shrink-0 flex items-center justify-center h-8 w-8 rounded-lg bg-silver-light text-ink hover:bg-silver cursor-pointer transition-colors"
          >
            <Square size={12} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send"
            disabled={busy || !value.trim()}
            className="shrink-0 flex items-center justify-center h-8 w-8 rounded-lg bg-orange-brand text-white hover:bg-[#cc4f22] disabled:bg-silver disabled:text-warm-gray disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowUp size={16} strokeWidth={2.25} />
          </button>
        )}
      </div>
    </form>
  );
});

export default Composer;
