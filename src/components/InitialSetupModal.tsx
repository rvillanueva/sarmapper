"use client";

import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import {
  bearingBetween,
  isValidLatLng,
  mergeBehaviorKeys,
  normalizeBearing,
  type LatLng,
} from "../utils/initialSetup";
import { parseSearchDescription } from "../server/parseSearchDescription";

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

const eyebrowClass =
  "font-mono text-[10px] tracking-[0.18em] uppercase text-warm-gray font-normal";

export default function InitialSetupModal({
  open,
  defaultBehaviorKeys,
  onSubmit,
  onSkip,
}: Props) {
  const [description, setDescription] = useState("");
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <Dialog.Backdrop className="fixed inset-0 bg-ink/30 backdrop-blur-[2px] z-100" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-101 bg-white border border-rule-strong rounded-md shadow-[0_8px_32px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.04)] w-[calc(100vw-2rem)] max-w-md max-h-[90vh] overflow-y-auto p-7">
          <div className="flex items-start justify-between mb-5 pb-4 border-b border-rule">
            <div>
              <div className={eyebrowClass + " mb-1"}>New search</div>
              <Dialog.Title className="font-serif text-2xl text-ink m-0 leading-none">
                Missing subject
              </Dialog.Title>
            </div>
            <Dialog.Close
              aria-label="Skip setup"
              className="p-1 rounded-sm hover:bg-silver-light text-warm-gray hover:text-charcoal cursor-pointer transition-colors"
            >
              <X size={18} strokeWidth={1.5} />
            </Dialog.Close>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label
              htmlFor="situation-input"
              className="block mb-3 text-[13px] text-slate-warm font-light leading-relaxed"
            >
              Describe the missing subject, where they were last seen and
              which way they were heading.
            </label>
            <textarea
              id="situation-input"
              rows={5}
              className={`w-full resize-y rounded-sm border bg-white px-3 py-2 text-[14px] text-charcoal outline-none focus:border-charcoal transition-colors font-light leading-relaxed ${
                error ? "border-orange-brand" : "border-rule-strong"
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
                className="mt-1.5 mb-0 text-[12px] text-orange-brand leading-snug"
              >
                {error}
              </p>
            )}
            <p className="mt-2 mb-0 text-[11.5px] text-warm-gray font-light leading-relaxed">
              Locations from place names are approximate. Drag the markers on
              the map to adjust.
            </p>

            <div className="mt-5 flex items-center justify-between gap-3 pt-4 border-t border-rule">
              <button
                type="button"
                onClick={onSkip}
                disabled={parsing}
                className="px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-warm-gray hover:text-charcoal transition-colors cursor-pointer disabled:opacity-50"
              >
                Skip
              </button>
              <button
                type="submit"
                disabled={parsing}
                className="px-5 py-2.5 rounded-sm bg-ink text-white font-mono text-[11px] uppercase tracking-[0.14em] hover:bg-charcoal transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {parsing ? "Reading…" : "Plot search area"}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
