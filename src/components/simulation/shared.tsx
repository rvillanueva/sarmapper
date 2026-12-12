import { Play, Square, Trash2 } from "lucide-react";
import { useSimulationStore } from "../../store/simulationStore";
import {
  CONTAINMENT_COLOR,
  CONTAINMENT_COLOR_DARK,
  SHADING_RAMPS,
  type SimulationDisplayMode,
} from "../../services/simulation/SimulationLayer";

export const fieldLabelClass = "text-[12px] font-medium text-slate-warm";

/**
 * The two simulated contours, in output order. Deliberately named without
 * percentages: the movement model is unvalidated, so they aren't quoted as
 * probabilities.
 */
export const CONTOURS = [
  { name: "Core", description: "Where simulated subjects concentrated most" },
  { name: "Extent", description: "Where nearly all simulated subjects ended" },
] as const;

/** CSS gradient matching the density shading drawn on the map for a view. */
export function shadingGradient(mode: SimulationDisplayMode) {
  const { low, high } = SHADING_RAMPS[mode];
  const mid = low.map((v, i) => Math.round((v + high[i]) / 2));
  return `linear-gradient(to right, rgba(${low},0.2), rgba(${mid},0.7), rgba(${high},0.95))`;
}

/** Key for the density shading of the current view. */
export function ShadingKey() {
  const mode = useSimulationStore((s) => s.mode);
  return (
    <div>
      <div className="text-[12px] text-charcoal mb-1">
        {mode === "final" ? "Where simulated subjects ended up" : "Where simulated subjects travelled"}
      </div>
      <span aria-hidden className="block h-2 w-full rounded-full" style={{ background: shadingGradient(mode) }} />
      <div className="mt-0.5 flex justify-between text-[11px] text-warm-gray">
        <span>Fewer</span>
        <span>More</span>
      </div>
    </div>
  );
}

/** Line sample matching how each contour is drawn on the map. */
export function ContourSwatch({ index }: { index: number }) {
  return (
    <span aria-hidden className="inline-flex w-5 shrink-0 items-center">
      <span
        className="w-full"
        style={
          index === 0
            ? { borderTop: `2px solid ${CONTAINMENT_COLOR_DARK}` }
            : { borderTop: `1.5px dashed ${CONTAINMENT_COLOR}` }
        }
      />
    </span>
  );
}

/** Found location / travel corridors switch. */
export function ModeToggle() {
  const mode = useSimulationStore((s) => s.mode);
  const setMode = useSimulationStore((s) => s.setMode);
  return (
    <div className="flex gap-0.5 rounded-md bg-silver-light p-0.5" role="group" aria-label="Simulation view">
      {(
        [
          ["final", "Found location"],
          ["paths", "Travel corridors"],
        ] as const
      ).map(([m, label]) => (
        <button
          key={m}
          onClick={() => setMode(m)}
          aria-pressed={mode === m}
          className={`flex-1 px-2 py-1 rounded-[5px] text-[12px] font-medium cursor-pointer transition-colors ${
            mode === m
              ? "bg-white text-ink shadow-[0_1px_2px_rgba(26,24,22,0.12)]"
              : "text-slate-warm hover:text-ink"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Run / cancel / clear, with the progress bar while a run is going. */
export function RunControls() {
  const s = useSimulationStore();
  if (s.status === "running") {
    return (
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-charcoal truncate">{s.message}</span>
          <button
            onClick={s.cancel}
            className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-slate-warm hover:text-ink cursor-pointer"
          >
            <Square size={11} /> Cancel
          </button>
        </div>
        <div className="mt-1 h-1.5 w-full bg-silver-light rounded-full overflow-hidden">
          <div
            className="h-full bg-orange-brand transition-[width] duration-200"
            style={{ width: `${Math.round(s.progress * 100)}%` }}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <button
        onClick={() => s.run()}
        className={`flex-1 flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium cursor-pointer transition-colors ${
          s.result && !s.stale
            ? "bg-white text-charcoal border border-rule-strong hover:bg-snow"
            : "bg-ink text-white hover:bg-charcoal"
        }`}
      >
        <Play size={13} /> {s.result ? "Run again" : "Run simulation"}
      </button>
      {s.result && (
        <button
          onClick={s.clear}
          aria-label="Clear simulation"
          title="Clear simulation"
          className="flex items-center justify-center px-2.5 border border-rule-strong rounded-md text-slate-warm hover:text-ink hover:bg-snow cursor-pointer"
        >
          <Trash2 size={14} />
        </button>
      )}
    </div>
  );
}
