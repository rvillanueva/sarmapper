import { useEffect, useRef, useState } from "react";
import { useProjectStore } from "../store/projectStore";
import { UNTITLED } from "../store/projects";

const MAX_LENGTH = 120;

/** The search's title in the navbar: click it to rename the search. */
export default function EditableTitle({ className = "" }: { className?: string }) {
  const title = useProjectStore((s) => s.title);
  const renameTitle = useProjectStore((s) => s.renameTitle);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const shown = title || UNTITLED;

  function start() {
    setDraft(shown);
    setEditing(true);
  }

  function commit() {
    const next = draft.trim().replace(/\s+/g, " ");
    if (next && next !== title) renameTitle(next);
    setEditing(false);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        maxLength={MAX_LENGTH}
        aria-label="Search name"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className={`min-w-0 w-full max-w-[28rem] h-7 -ml-1.5 px-1.5 rounded-md border border-rule-strong bg-white text-[14px] text-ink outline-none focus:border-orange-brand ${className}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      title="Rename search"
      aria-label={`Rename search: ${shown}`}
      className={`min-w-0 h-7 -ml-1.5 px-1.5 rounded-md truncate text-left text-[14px] text-charcoal hover:bg-snow hover:text-ink cursor-text transition-colors ${className}`}
    >
      {shown}
    </button>
  );
}
