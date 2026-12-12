import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Dices, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { SEGMENT_COLOR } from "../services/simulation/SimulationLayer";
import {
  HotspotBadge,
  ModeToggle,
  RunControls,
  SegmentBadge,
  fieldLabelClass,
  pct,
  segmentName,
} from "./simulation/shared";

const iconButtonClass =
  "p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors";

/**
 * The simulation's overlay on the map: what's needed to read the result at a
 * glance (status, view, the lead hotspot and trail segment) and to run it.
 * Settings, the full ranked lists and calibration live in the details sheet.
 */
export default function SimulationPanel() {
  const open = useUiStore((u) => u.simulationPanelOpen);
  const setOpen = useUiStore((u) => u.setSimulationPanelOpen);
  const detailsOpen = useUiStore((u) => u.simulationDetailsOpen);
  const setDetailsOpen = useUiStore((u) => u.setSimulationDetailsOpen);
  const s = useSimulationStore();

  // The details sheet carries everything the card does, so the card folds
  // back to its button while the sheet is open.
  if (!open || detailsOpen) {
    return (
      <button
        onClick={() => (detailsOpen ? setDetailsOpen(false) : setOpen(true))}
        aria-label="Open movement simulation"
        aria-pressed={detailsOpen}
        title="Movement simulation (experimental)"
        className={`flex items-center justify-center h-8 w-8 map-surface hover:text-ink cursor-pointer transition-colors ${
          s.result || detailsOpen ? "text-orange-brand" : "text-charcoal"
        }`}
      >
        <Dices size={16} strokeWidth={1.75} />
      </button>
    );
  }

  const result = s.result;
  const running = s.status === "running";

  return (
    <div className="map-surface w-[280px] max-w-[calc(100vw-20px)] max-h-full overflow-y-auto">
      <div className="flex items-center justify-between px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="text-[13px] font-semibold text-ink whitespace-nowrap">Simulation</div>
          <span
            className="text-[10px] font-medium text-orange-brand bg-orange-brand/10 rounded-full px-1.5 py-0.5 leading-none"
            title="Movement rules are estimates and haven't been validated against real incidents. Results show where simulated subjects clustered, not probabilities."
          >
            Experimental
          </span>
        </div>
        <div className="flex items-center -mr-1">
          <button
            onClick={() => setDetailsOpen(true)}
            aria-label="Simulation settings and details"
            title="Settings and details"
            className={iconButtonClass}
          >
            <SlidersHorizontal size={14} strokeWidth={1.75} />
          </button>
          <button onClick={() => setOpen(false)} aria-label="Close simulation panel" className={iconButtonClass}>
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="px-3 pb-3 space-y-2.5">
        {!result && !running && (
          <>
            <p className="text-[12px] text-slate-warm leading-snug m-0">
              Walks thousands of simulated subjects over real terrain from the planning point to
              show where they cluster.
            </p>
            <SettingsSummary onEdit={() => setDetailsOpen(true)} />
          </>
        )}

        {s.status === "error" && s.error && (
          <div className="text-[12px] text-orange-brand leading-snug">{s.error}</div>
        )}

        {result && s.stale && (
          <div className="flex items-start gap-1.5 text-[12px] text-orange-brand leading-snug">
            <TriangleAlert size={12} className="mt-0.5 shrink-0" />
            Inputs changed since this run.
          </div>
        )}

        {result && (
          <>
            <ModeToggle />
            <ResultHighlights />
            <button
              onClick={() => setDetailsOpen(true)}
              className="w-full flex items-center justify-between gap-2 text-[12px] text-slate-warm hover:text-ink cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {result.warnings.length > 0 && (
                  <TriangleAlert size={12} className="shrink-0 text-orange-brand" aria-hidden />
                )}
                <span className="truncate">
                  {result.warnings.length > 0
                    ? `${result.warnings.length} note${result.warnings.length === 1 ? "" : "s"} · all results`
                    : "All results and calibration"}
                </span>
              </span>
              <ChevronRight size={13} className="shrink-0" />
            </button>
          </>
        )}

        <RunControls />
      </div>
    </div>
  );
}

/** One line of the current inputs, so a run is never a surprise. */
function SettingsSummary({ onEdit }: { onEdit: () => void }) {
  const agents = useSimulationStore((s) => s.agents);
  const hours = useSimulationStore((s) => s.hoursElapsed);
  const walkTrails = useSimulationStore((s) => s.walkTrails);
  const parts = [
    `${agents.toLocaleString()} subjects`,
    hours == null ? "any time missing" : `${hours} h missing`,
    ...(walkTrails ? ["trails first"] : []),
  ];
  return (
    <div className="flex items-baseline justify-between gap-2 text-[12px]">
      <span className="text-charcoal">{parts.join(" · ")}</span>
      <button onClick={onEdit} className="shrink-0 font-medium text-slate-warm hover:text-ink underline-offset-2 hover:underline cursor-pointer">
        Edit
      </button>
    </div>
  );
}

/**
 * The selected (or top-ranked) hotspot and trail segment, with arrows to step
 * through the rest without opening the full lists.
 */
function ResultHighlights() {
  const result = useSimulationStore((s) => s.result)!;
  const selectedRank = useSimulationStore((s) => s.selectedRank);
  const selectedSegment = useSimulationStore((s) => s.selectedSegment);
  const selectHotspot = useSimulationStore((s) => s.selectHotspot);
  const selectSegment = useSimulationStore((s) => s.selectSegment);

  const { hotspots, trailSegments } = result;
  if (hotspots.length === 0 && trailSegments.length === 0) {
    return <div className="text-[12px] text-slate-warm">No distinct hotspots.</div>;
  }

  const hIndex = Math.max(0, hotspots.findIndex((h) => h.rank === selectedRank));
  const h = hotspots[hIndex];
  const tIndex = Math.max(0, trailSegments.findIndex((t) => t.rank === selectedSegment));
  const t = trailSegments[tIndex];

  return (
    <div className="space-y-1.5">
      {h && (
        <Highlight
          label={selectedRank === h.rank ? `Hotspot ${hIndex + 1} of ${hotspots.length}` : `Top hotspot · ${hotspots.length} total`}
          selected={selectedRank === h.rank}
          onSelect={() => selectHotspot(h.rank, true)}
          onStep={
            hotspots.length > 1
              ? (d) => {
                  const next = hotspots[(hIndex + d + hotspots.length) % hotspots.length];
                  if (selectedRank !== next.rank) selectHotspot(next.rank, true);
                }
              : undefined
          }
        >
          <HotspotBadge rank={h.rank} />
          <span className="text-[13px] text-ink tabular-nums whitespace-nowrap">
            {pct(h.probability)} <span className="text-[12px] text-slate-warm">of subjects</span>
          </span>
          <span className="ml-auto text-[12px] text-warm-gray tabular-nums whitespace-nowrap">
            {h.areaKm2.toFixed(1)} km²
          </span>
        </Highlight>
      )}
      {t && (
        <Highlight
          label={
            selectedSegment === t.rank
              ? `Trail segment ${tIndex + 1} of ${trailSegments.length}`
              : `Top trail segment · ${trailSegments.length} total`
          }
          selected={selectedSegment === t.rank}
          onSelect={() => selectSegment(t.rank, true)}
          onStep={
            trailSegments.length > 1
              ? (d) => {
                  const next = trailSegments[(tIndex + d + trailSegments.length) % trailSegments.length];
                  if (selectedSegment !== next.rank) selectSegment(next.rank, true);
                }
              : undefined
          }
        >
          <SegmentBadge rank={t.rank} color={SEGMENT_COLOR} />
          <span className="text-[13px] text-ink truncate">{segmentName(t)}</span>
          <span className="ml-auto text-[12px] text-warm-gray tabular-nums shrink-0">{pct(t.probability)}</span>
        </Highlight>
      )}
    </div>
  );
}

function Highlight({
  label,
  selected,
  onSelect,
  onStep,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  onStep?: (delta: number) => void;
  children: ReactNode;
}) {
  return (
    <div>
      <div className={`${fieldLabelClass} mb-0.5`}>{label}</div>
      <div className="flex items-center gap-0.5">
        <button
          onClick={onSelect}
          aria-pressed={selected}
          title="Show on map"
          className={`flex-1 min-w-0 flex items-center gap-2 px-1.5 py-1 rounded-md cursor-pointer text-left ${
            selected ? "bg-silver-light" : "hover:bg-snow"
          }`}
        >
          {children}
        </button>
        {onStep && (
          <>
            <button onClick={() => onStep(-1)} aria-label="Previous" className={iconButtonClass}>
              <ChevronLeft size={14} strokeWidth={1.75} />
            </button>
            <button onClick={() => onStep(1)} aria-label="Next" className={iconButtonClass}>
              <ChevronRight size={14} strokeWidth={1.75} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
