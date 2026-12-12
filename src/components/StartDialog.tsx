"use client";

import { Dialog } from "@base-ui/react/dialog";
import { MapPin } from "lucide-react";
import NewSearchForm from "./NewSearchForm";

/**
 * Opens over a new search: describe the incident and the assistant sets up
 * the map, or set up the map by hand. Those are the only ways out: clicking
 * outside and Escape don't dismiss it.
 */
export default function StartDialog({
  open,
  onStart,
  onSkip,
}: {
  open: boolean;
  onStart: (prompt: string) => void;
  onSkip: () => void;
}) {
  return (
    <Dialog.Root open={open} disablePointerDismissal>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-100 bg-ink/30 backdrop-blur-[2px] transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-101 w-[calc(100%-1.5rem)] max-w-[640px] max-h-[calc(100dvh-1.5rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white px-4 sm:px-8 pt-8 pb-5 shadow-2xl outline-none transition-[opacity,scale] duration-200 data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98]">
          <div className="mb-6 text-center">
            <img
              src="/sarmapper-logo-compact.svg"
              alt=""
              aria-hidden="true"
              className="mx-auto mb-4 h-9 w-auto"
            />
            <Dialog.Title className="m-0 text-[26px] sm:text-[28px] font-semibold text-ink tracking-[-0.02em] leading-tight">
              Who&apos;s missing?
            </Dialog.Title>
            <Dialog.Description className="mt-2 mb-0 text-[15px] text-slate-warm leading-relaxed">
              Describe the subject, where they were last seen and which way they were heading.
              The assistant will plot the search area.
            </Dialog.Description>
          </div>

          <NewSearchForm onStart={onStart} />

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-slate-warm hover:text-ink hover:bg-silver-light cursor-pointer transition-colors"
            >
              <MapPin size={14} strokeWidth={1.75} />
              Set it up myself
            </button>
          </div>
          <p className="mt-4 mb-0 text-center text-[11px] text-warm-gray leading-relaxed">
            A supplemental planning tool based on lost person behavior statistics. To report a
            missing person, contact local law enforcement.
          </p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
