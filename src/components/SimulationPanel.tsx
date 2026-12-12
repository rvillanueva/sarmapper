import { ChevronRight, Dices, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { AssignmentList, ModeToggle, RunControls, ShadingKey } from "./simulation/shared";

const iconButtonClass =
  "p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors";

/**
 * The simulation's overlay on the map: what's needed to read the result at a
 * glance (status, view and a key to the shading) and to run it.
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
        className={`flex shrink-0 items-center justify-center h-8 w-8 map-surface hover:text-ink cursor-pointer transition-colors ${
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
            <ShadingKey />
            {result.assignments.length > 0 && (
              <div>
                <div className="text-[12px] font-medium text-slate-warm mb-1">Suggested assignments</div>
                <AssignmentList limit={3} />
                {result.assignments.length > 3 && (
                  <button
                    onClick={() => setDetailsOpen(true)}
                    className="mt-0.5 text-[11px] text-warm-gray hover:text-ink cursor-pointer"
                  >
                    {result.assignments.length - 3} more in details
                  </button>
                )}
              </div>
            )}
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
