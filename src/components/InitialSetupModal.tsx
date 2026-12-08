import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Crosshair, LocateFixed, MapPin, Sparkles, X } from "lucide-react";
import ProfileSelector from "./ProfileSelector";
import BehaviorProfiles from "../services/statistics/StatisticalBehaviorProfiles";
import searchMap from "../store/searchMap";
import {
  COMPASS_DIRECTIONS,
  formatLatLng,
  mergeBehaviorKeys,
  normalizeBearing,
  parseLatLng,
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
  mapCenter: LatLng | null;
  onSubmit: (result: InitialSetupResult) => void;
  onSkip: () => void;
}

const profiles = new BehaviorProfiles();

const eyebrowClass =
  "font-mono text-[10px] tracking-[0.18em] uppercase text-warm-gray font-normal";
const sectionLabelClass =
  "font-mono text-[10px] tracking-[0.18em] uppercase text-charcoal mb-3 flex items-baseline gap-2";
const secondaryButtonClass =
  "flex items-center gap-1.5 rounded-sm border border-rule-strong bg-white px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-charcoal hover:border-charcoal hover:bg-snow transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export default function InitialSetupModal({
  open,
  defaultBehaviorKeys,
  mapCenter,
  onSubmit,
  onSkip,
}: Props) {
  const [behaviorKeys, setBehaviorKeys] = useState(defaultBehaviorKeys);
  const [pointInput, setPointInput] = useState("");
  const [pointError, setPointError] = useState<string | null>(null);
  const [bearing, setBearing] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [description, setDescription] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  // Normalize the selection so dependent dropdowns always have a valid value.
  const behavior = useMemo(
    () => profiles.getClosestBehaviorByHierarchy(behaviorKeys),
    [behaviorKeys],
  );
  const profileTree = useMemo(() => profiles.getProfiles(), []);

  useEffect(() => {
    if (!picking) return;
    const handleClick = (evt: { lngLat: LatLng }) => {
      setPointInput(formatLatLng(evt.lngLat));
      setPointError(null);
      setPicking(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPicking(false);
    };
    searchMap.on("click", handleClick);
    window.addEventListener("keydown", handleKey);
    return () => {
      searchMap.off("click", handleClick);
      window.removeEventListener("keydown", handleKey);
    };
  }, [picking]);

  function useMyLocation() {
    if (!("geolocation" in navigator)) {
      setPointError("Location is not available in this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPointInput(
          formatLatLng({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        );
        setPointError(null);
      },
      () => {
        setLocating(false);
        setPointError("Could not get your location.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function fillFromDescription() {
    if (!description.trim() || parsing) return;
    setParsing(true);
    setParseMessage(null);
    try {
      const result = await parseSearchDescription({ data: { description } });
      if (!result.ok) {
        setParseMessage({ tone: "error", text: result.error });
        return;
      }
      const parsed = result.data;
      const missing: string[] = [];

      if (parsed.profile || parsed.environment || parsed.terrain) {
        setBehaviorKeys((keys) =>
          mergeBehaviorKeys(keys, [
            parsed.profile,
            parsed.environment,
            parsed.terrain,
          ]),
        );
      } else {
        missing.push("subject");
      }

      const notes: string[] = [];
      const point = parsed.last_known_point;
      if (point && parseLatLng(formatLatLng(point))) {
        setPointInput(formatLatLng(point));
        setPointError(null);
        if (parsed.last_known_point_source !== "stated") {
          notes.push(
            `Last known point is an estimate${
              parsed.last_known_place ? ` for ${parsed.last_known_place}` : ""
            }; check it on the map.`,
          );
        }
      } else {
        missing.push(
          parsed.last_known_place
            ? `coordinates for ${parsed.last_known_place}`
            : "last known point",
        );
      }

      if (parsed.bearing_degrees !== null && Number.isFinite(parsed.bearing_degrees)) {
        setBearing(normalizeBearing(Math.round(parsed.bearing_degrees)));
      } else {
        missing.push("direction of travel");
      }

      if (missing.length) {
        notes.push(`Not found in description: ${missing.join(", ")}.`);
      } else if (!notes.length) {
        notes.push("Review the fields below.");
      }
      setParseMessage({ tone: "info", text: [parsed.summary, ...notes].join(" ") });
    } catch {
      setParseMessage({
        tone: "error",
        text: "Description parsing failed. Fill in the fields below instead.",
      });
    } finally {
      setParsing(false);
    }
  }

  const customBearing =
    bearing !== null && !COMPASS_DIRECTIONS.some((d) => d.bearing === bearing)
      ? bearing
      : null;

  function useMapCenter() {
    if (!mapCenter) return;
    setPointInput(formatLatLng(mapCenter));
    setPointError(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const point = parseLatLng(pointInput);
    if (!point) {
      setPointError(
        pointInput.trim()
          ? "Enter coordinates as latitude, longitude (e.g. 37.7757, -119.3487)."
          : "Set the last known point to continue.",
      );
      return;
    }
    onSubmit({
      behaviorKeys: behavior.hierarchy,
      lastKnownPoint: point,
      bearing,
    });
  }

  function handleOpenChange(next: boolean) {
    if (!next && !picking) onSkip();
  }

  return (
    <>
      {open && picking && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-md border border-rule-strong bg-white px-4 py-2.5 shadow-[0_8px_32px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.04)]">
          <Crosshair
            size={14}
            strokeWidth={1.75}
            className="text-orange-brand shrink-0"
          />
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-charcoal">
            Click the map at the last known point
          </span>
          <button
            type="button"
            onClick={() => setPicking(false)}
            className="font-mono text-[10px] uppercase tracking-[0.12em] text-orange-brand hover:text-charcoal cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
      <Dialog.Root open={open && !picking} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-ink/30 backdrop-blur-[2px] z-100" />
          <Dialog.Popup className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-101 bg-white border border-rule-strong rounded-md shadow-[0_8px_32px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.04)] w-[calc(100vw-2rem)] max-w-md max-h-[90vh] overflow-y-auto p-7">
            <div className="flex items-start justify-between mb-5 pb-4 border-b border-rule">
              <div>
                <div className={eyebrowClass + " mb-1"}>New search</div>
                <Dialog.Title className="font-serif text-2xl text-ink m-0 leading-none">
                  Missing subject
                </Dialog.Title>
                <Dialog.Description className="mt-2 mb-0 text-[13px] text-slate-warm font-light leading-relaxed">
                  Describe the subject and where they were last seen to plot
                  statistical search areas.
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Skip setup"
                className="p-1 rounded-sm hover:bg-silver-light text-warm-gray hover:text-charcoal cursor-pointer transition-colors"
              >
                <X size={18} strokeWidth={1.5} />
              </Dialog.Close>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              <section>
                <label htmlFor="situation-input" className={sectionLabelClass}>
                  Describe the situation
                  <span className="normal-case tracking-normal font-sans text-warm-gray">
                    optional
                  </span>
                </label>
                <textarea
                  id="situation-input"
                  rows={3}
                  className="w-full resize-y rounded-sm border border-rule-strong bg-white px-3 py-2 text-[13px] text-charcoal outline-none focus:border-charcoal transition-colors font-light leading-relaxed"
                  placeholder="e.g. 72-year-old man with dementia walked away from Tuolumne Meadows campground around 4pm, last seen heading east along the river."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      fillFromDescription();
                    }
                  }}
                />
                <div className="mt-2 flex items-start gap-3">
                  <button
                    type="button"
                    className={secondaryButtonClass + " shrink-0"}
                    onClick={fillFromDescription}
                    disabled={!description.trim() || parsing}
                  >
                    <Sparkles size={12} strokeWidth={1.75} />
                    {parsing ? "Reading…" : "Fill in from description"}
                  </button>
                  {parseMessage && (
                    <p
                      role="status"
                      className={`m-0 text-[12px] leading-snug ${
                        parseMessage.tone === "error"
                          ? "text-orange-brand"
                          : "text-slate-warm"
                      }`}
                    >
                      {parseMessage.text}
                    </p>
                  )}
                </div>
              </section>

              <section>
                <div className={sectionLabelClass}>
                  <span className="text-orange-brand">01</span> Subject
                </div>
                <ProfileSelector
                  profiles={profileTree}
                  behavior={behavior}
                  setBehaviorByKeys={setBehaviorKeys}
                />
              </section>

              <section>
                <label htmlFor="lkp-input" className={sectionLabelClass}>
                  <span className="text-orange-brand">02</span> Last known point
                </label>
                <input
                  id="lkp-input"
                  className={`w-full rounded-sm border bg-white px-3 py-2 font-mono text-[12px] text-charcoal outline-none focus:border-charcoal transition-colors ${
                    pointError ? "border-orange-brand" : "border-rule-strong"
                  }`}
                  placeholder="Latitude, longitude"
                  value={pointInput}
                  onChange={(e) => {
                    setPointInput(e.target.value);
                    setPointError(null);
                  }}
                  aria-invalid={Boolean(pointError)}
                  aria-describedby={pointError ? "lkp-error" : undefined}
                  autoComplete="off"
                />
                {pointError && (
                  <p
                    id="lkp-error"
                    className="mt-1.5 mb-0 text-[12px] text-orange-brand"
                  >
                    {pointError}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => setPicking(true)}
                  >
                    <Crosshair size={12} strokeWidth={1.75} />
                    Pick on map
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={useMapCenter}
                    disabled={!mapCenter}
                  >
                    <MapPin size={12} strokeWidth={1.75} />
                    Map center
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={useMyLocation}
                    disabled={locating}
                  >
                    <LocateFixed size={12} strokeWidth={1.75} />
                    {locating ? "Locating…" : "My location"}
                  </button>
                </div>
              </section>

              <section>
                <div className={sectionLabelClass} id="direction-label">
                  <span className="text-orange-brand">03</span> Direction of
                  travel
                </div>
                <div
                  role="radiogroup"
                  aria-labelledby="direction-label"
                  className="grid grid-cols-3 gap-1.5 w-fit mx-auto"
                >
                  {COMPASS_DIRECTIONS.map((d) => {
                    const value = d.bearing;
                    const selected = bearing === value;
                    return (
                      <button
                        key={d.label}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={d.name}
                        onClick={() => setBearing(value)}
                        className={`h-11 rounded-sm border font-mono uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                          value === null ? "w-20 text-[9px]" : "w-20 text-[11px]"
                        } ${
                          selected
                            ? "bg-ink border-ink text-white"
                            : "bg-white border-rule-strong text-charcoal hover:border-charcoal hover:bg-snow"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 mb-0 text-center text-[11.5px] text-warm-gray font-light">
                  {customBearing !== null ? (
                    <>
                      <span className="font-mono text-charcoal">
                        Bearing {customBearing}°
                      </span>{" "}
                      from description.{" "}
                    </>
                  ) : null}
                  You can drag the direction arrow on the map to refine it.
                </p>
              </section>

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-rule">
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-warm-gray hover:text-charcoal transition-colors cursor-pointer"
                >
                  Skip
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-sm bg-ink text-white font-mono text-[11px] uppercase tracking-[0.14em] hover:bg-charcoal transition-colors cursor-pointer"
                >
                  Plot search area
                </button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
