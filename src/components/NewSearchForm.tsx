"use client";

import { useRef, useState } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import Composer from "./Composer";
import { INCIDENT_EXAMPLES } from "../chat/examples";
import { MAX_PROMPT_CHARS } from "../chat/limits";
import {
  backdropClass,
  ghostButtonClass,
  modalDescriptionClass,
  modalPanelBase,
  modalTitleClass,
  primaryButtonClass,
} from "./ui";

/**
 * The incident description that starts a search, with example incidents.
 * Used on the start dialog and on the searches page.
 */
export default function NewSearchForm({
  onStart,
  busy = false,
}: {
  onStart: (prompt: string) => void;
  busy?: boolean;
}) {
  const [draft, setDraft] = useState("");
  /** An example waiting on confirmation before it replaces typed text. */
  const [pendingExample, setPendingExample] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const start = () => {
    const prompt = draft.trim();
    if (prompt && !busy) onStart(prompt);
  };

  const useExample = (text: string) => {
    setDraft(text);
    inputRef.current?.focus();
  };

  const pickExample = (text: string) => {
    const current = draft.trim();
    if (current && current !== text) setPendingExample(text);
    else useExample(text);
  };

  return (
    <>
      <Composer
        id="situation-input"
        maxLength={MAX_PROMPT_CHARS}
        ref={inputRef}
        label="Situation description"
        value={draft}
        onChange={setDraft}
        onSubmit={start}
        busy={busy}
        minRows={3}
        autoFocus
        placeholder="e.g. 72-year-old man with dementia walked away from Tuolumne Meadows Campground around 4pm, last seen heading east along the river."
      />

      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        {INCIDENT_EXAMPLES.map((ex) => (
          <button
            key={ex.label}
            type="button"
            onClick={() => pickExample(ex.text)}
            title={ex.text}
            className="rounded-full border border-rule-strong bg-white px-3 py-1 text-[12px] text-charcoal hover:bg-snow hover:border-aluminum cursor-pointer transition-colors"
          >
            {ex.label}
          </button>
        ))}
      </div>

      <AlertDialog.Root
        open={pendingExample !== null}
        onOpenChange={(open) => !open && setPendingExample(null)}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={backdropClass} />
          <AlertDialog.Popup className={`${modalPanelBase} max-w-sm`}>
            <AlertDialog.Title className={modalTitleClass}>Replace your description?</AlertDialog.Title>
            <AlertDialog.Description className={modalDescriptionClass}>
              The example will replace the text you&apos;ve typed.
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Close className={ghostButtonClass}>Keep my text</AlertDialog.Close>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => {
                  if (pendingExample) useExample(pendingExample);
                  setPendingExample(null);
                }}
              >
                Replace
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
