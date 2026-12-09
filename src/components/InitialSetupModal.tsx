"use client";

import { useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Sparkles, X } from "lucide-react";
import { INCIDENT_EXAMPLES } from "../chat/examples";
import {
  backdropClass,
  closeButtonClass,
  ghostButtonClass,
  inputClass,
  modalDescriptionClass,
  modalPanelBase,
  modalTitleClass,
  primaryButtonClass,
  sectionLabelClass,
} from "./ui";
import { MAX_PROMPT_CHARS } from "../chat/limits";

interface Props {
  open: boolean;
  /** Hands the description to the assistant, which sets up the map. */
  onSubmit: (description: string) => void;
  onSkip: () => void;
}

export default function InitialSetupModal({ open, onSubmit, onSkip }: Props) {
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const text = description.trim();
    if (!text) {
      setError("Describe the missing subject to continue.");
      return;
    }
    onSubmit(text);
  }

  function fillExample(text: string) {
    setDescription(text);
    setError(null);
    textareaRef.current?.focus();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onSkip()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup
          initialFocus={textareaRef}
          className={`${modalPanelBase} max-w-lg`}
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <Dialog.Title className={modalTitleClass}>New search</Dialog.Title>
              <Dialog.Description className={modalDescriptionClass}>
                Describe the missing subject, where they were last seen and
                which way they were heading. The assistant will set up the map.
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Skip setup" className={closeButtonClass}>
              <X size={18} strokeWidth={1.75} />
            </Dialog.Close>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label htmlFor="situation-input" className="sr-only">
              Situation description
            </label>
            <textarea
              id="situation-input"
              maxLength={MAX_PROMPT_CHARS}
              ref={textareaRef}
              rows={5}
              className={`${inputClass} resize-y leading-relaxed ${
                error ? "!border-orange-brand" : ""
              }`}
              placeholder="e.g. 72-year-old man with dementia walked away from Tuolumne Meadows Campground in Yosemite around 4pm, last seen heading east along the river."
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "situation-error" : undefined}
            />
            {error && (
              <p
                id="situation-error"
                role="alert"
                className="mt-1.5 mb-0 text-[13px] text-orange-brand leading-snug"
              >
                {error}
              </p>
            )}

            <div className="mt-3">
              <div className={`${sectionLabelClass} mb-1.5`}>Try an example</div>
              <div className="flex flex-wrap gap-1.5">
                {INCIDENT_EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => fillExample(ex.text)}
                    title={ex.text}
                    aria-pressed={description === ex.text}
                    className={`rounded-full border px-2.5 py-1 text-[12px] cursor-pointer transition-colors ${
                      description === ex.text
                        ? "border-ink bg-ink text-white"
                        : "border-rule-strong text-charcoal hover:bg-snow hover:border-aluminum"
                    }`}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-3 mb-0 text-[12px] text-warm-gray leading-relaxed">
              Locations from place names are approximate. Drag the markers on
              the map to adjust, or keep refining with the assistant.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={onSkip} className={ghostButtonClass}>
                Skip
              </button>
              <button type="submit" className={primaryButtonClass}>
                <Sparkles size={14} strokeWidth={1.75} />
                Plot search area
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
