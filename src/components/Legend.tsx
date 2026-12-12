import { useEffect, useRef, useState } from "react";
import { Info, X } from "lucide-react";
import { useSimulationStore } from "../store/simulationStore";
import { ASSIGNMENT_COLOR, CONTAINMENT_COLOR, CONTAINMENT_COLOR_DARK, SEGMENT_COLOR } from "../services/simulation/SimulationLayer";
import { shadingGradient } from "./simulation/shared";

const MOBILE_QUERY = "(max-width: 720px)";

const itemClass = "flex items-center gap-2.5 text-[13px] text-charcoal leading-snug";
const swatchClass = "inline-flex w-7 shrink-0 items-center justify-center";

/** Map key, collapsed behind an info button so it stays out of the way. */
export default function Legend() {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const simulationShown = useSimulationStore((s) => s.result != null);
  const simulationMode = useSimulationStore((s) => s.mode);
  const showContours = useSimulationStore((s) => s.showContours);
  const hasAssignments = useSimulationStore((s) => (s.result?.assignments.length ?? 0) > 0);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(MOBILE_QUERY);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      {open && (
        <div
          id="map-legend"
          className="map-surface absolute bottom-full right-0 mb-2 w-[232px] p-3"
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="text-[13px] font-semibold text-ink">Legend</div>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close legend"
              className="-mr-1 p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
          <ul className="space-y-2 m-0 p-0 list-none">
            <li className={itemClass}>
              <span aria-hidden className={swatchClass}>
                <span className="h-3 w-3 rounded-full bg-orange-brand border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)]" />
              </span>
              Initial planning point (IPP / LKP)
            </li>
            <li className={itemClass}>
              <span aria-hidden className={swatchClass}>
                <span className="h-2.5 w-2.5 rounded-full bg-ink border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)]" />
              </span>
              Marker
            </li>
            <li className={itemClass}>
              <span aria-hidden className={swatchClass}>
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5">
                  <path
                    d="M12 2 L20.5 21.5 L12 17 L3.5 21.5 Z"
                    fill="#1a1816"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              Direction of travel
            </li>
            <li className={itemClass}>
              <span aria-hidden className={swatchClass}>
                <span className="h-0 w-full border-t-[1.5px] border-[#e25b2a]/70" />
              </span>
              Range ring (25/50/75/95%)
            </li>
            {simulationShown && (
              <li className="flex flex-col gap-1.5 pt-1">
                <span aria-hidden className="block h-2 w-full rounded-full" style={{ background: shadingGradient(simulationMode) }} />
                <span className="text-[11px] text-slate-warm">
                  {simulationMode === "final"
                    ? "Where simulated subjects ended up (darker = more)"
                    : "Where simulated subjects travelled (darker = more)"}
                </span>
              </li>
            )}
            {simulationShown && simulationMode === "final" && showContours && (
              <>
                <li className={itemClass}>
                  <span aria-hidden className={swatchClass}>
                    <span className="w-full" style={{ borderTop: `2px solid ${CONTAINMENT_COLOR_DARK}` }} />
                  </span>
                  Simulated core
                </li>
                <li className={itemClass}>
                  <span aria-hidden className={swatchClass}>
                    <span className="w-full" style={{ borderTop: `1.5px dashed ${CONTAINMENT_COLOR}` }} />
                  </span>
                  Simulated extent
                </li>
              </>
            )}
            {simulationShown && simulationMode === "final" && (
              <li className={itemClass}>
                <span aria-hidden className={swatchClass}>
                  <span className="w-full rounded-full" style={{ borderTop: `3px solid ${SEGMENT_COLOR}` }} />
                </span>
                Ranked trail segment
              </li>
            )}
            {simulationShown && simulationMode === "final" && hasAssignments && (
              <li className={itemClass}>
                <span aria-hidden className={swatchClass}>
                  <span className="w-full" style={{ borderTop: `1.5px dashed ${ASSIGNMENT_COLOR}` }} />
                </span>
                Suggested search assignment
              </li>
            )}
          </ul>
          <p className="mt-3 mb-0 pt-2.5 border-t border-rule text-[12px] text-slate-warm leading-snug">
            {isMobile ? "Long-press" : "Right-click"} the map to add markers or place the IPP.
          </p>
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Hide legend" : "Show legend"}
        aria-expanded={open}
        aria-controls="map-legend"
        className={`map-surface flex items-center justify-center h-8 w-8 cursor-pointer transition-colors ${
          open ? "text-ink" : "text-slate-warm hover:text-ink"
        }`}
      >
        <Info size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}
