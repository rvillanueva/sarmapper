"use client";

import { useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Sparkles, X } from "lucide-react";
import {
  bearingBetween,
  isValidLatLng,
  mergeBehaviorKeys,
  normalizeBearing,
  type LatLng,
} from "../utils/initialSetup";
import { parseSearchDescription } from "../server/parseSearchDescription";
import {
  backdropClass,
  closeButtonClass,
  ghostButtonClass,
  inputClass,
  modalDescriptionClass,
  modalPanelBase,
  modalTitleClass,
  primaryButtonClass,
} from "./ui";

export interface InitialSetupResult {
  behaviorKeys: string[];
  lastKnownPoint: LatLng;
  /** Bearing in degrees clockwise from north, or null if unknown. */
  bearing: number | null;
}

interface Props {
  open: boolean;
  defaultBehaviorKeys: string[];
  onSubmit: (result: InitialSetupResult) => void;
  onSkip: () => void;
}

export default function InitialSetupModal({
  open,
  defaultBehaviorKeys,
  onSubmit,
  onSkip,
}: Props) {
  const [description, setDescription] = useState("");
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  async function submit() {
    if (parsing) return;
    if (!description.trim()) {
      setError("Describe the missing subject to continue.");
      return;
    }
    setParsing(true);
    setError(null);
    try {
      const result = await parseSearchDescription(description);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const parsed = result.data;
      const point = parsed.last_known_point;
      if (!point || !isValidLatLng(point)) {
        setError(
          parsed.last_known_place
            ? `Couldn't place “${parsed.last_known_place}” on the map. Add coordinates or a more specific, well-known place.`
            : "Couldn't tell where the subject was last seen. Add a place name or coordinates.",
        );
        return;
      }
      let bearing: number | null = null;
      if (
        parsed.bearing_degrees !== null &&
        Number.isFinite(parsed.bearing_degrees)
      ) {
        bearing = normalizeBearing(Math.round(parsed.bearing_degrees));
      } else if (
        parsed.heading_toward_point &&
        isValidLatLng(parsed.heading_toward_point)
      ) {
        bearing = Math.round(bearingBetween(point, parsed.heading_toward_point));
      }
      onSubmit({
        behaviorKeys: mergeBehaviorKeys(defaultBehaviorKeys, [
          parsed.profile,
          parsed.environment,
          parsed.terrain,
        ]),
        lastKnownPoint: point,
        bearing,
      });
    } catch {
      setError("Couldn't read that description. Try again, or skip.");
    } finally {
      setParsing(false);
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next && !parsing) onSkip();
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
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
                which way they were heading.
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
              readOnly={parsing}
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
            <p className="mt-2 mb-0 text-[12px] text-warm-gray leading-relaxed">
              Locations from place names are approximate. Drag the markers on
              the map to adjust.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onSkip}
                disabled={parsing}
                className={ghostButtonClass}
              >
                Skip
              </button>
              <button
                type="submit"
                disabled={parsing}
                className={`${primaryButtonClass} disabled:cursor-wait`}
              >
                <Sparkles size={14} strokeWidth={1.75} />
                {parsing ? "Reading…" : "Plot search area"}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
