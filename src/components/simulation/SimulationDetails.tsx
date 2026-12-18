import { useEffect, type ReactNode } from "react";
import { TriangleAlert, X } from "lucide-react";
import { useSimulationStore } from "../../store/simulationStore";
import { useUiStore } from "../../store/uiStore";
import { useAppStore } from "../../store/appStore";
import { STRATEGIES, type StrategyId } from "../../services/simulation/strategies";
import { STRATEGY_COLORS } from "../../services/simulation/SimulationLayer";
import type { DepartureCause } from "../../services/simulation/engine";
import {
  Assignments,
  CONTOURS,
  ContourSwatch,
  ModeToggle,
  RunControls,
  fieldLabelClass,
} from "./shared";

const DEPARTURE_LABELS: Record<DepartureCause, string> = {
  enRoute: "along the way",
  junction: "at a junction",
  highPoint: "at a summit or high point",
  deadEnd: "where the trail ends",
};

const fieldClass =
  "mt-1 w-full rounded-md border border-rule-strong bg-white px-2 py-1.5 text-[13px] text-ink outline-none focus:border-charcoal disabled:opacity-60";
const AGENT_OPTIONS = [1000, 2500, 5000, 10000];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-4 py-3 border-t border-rule first:border-t-0">
      <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-warm-gray">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Side sheet for working with the simulation in depth: its inputs, display
 * options, and how the run compares with the
 * behavior statistics. Non-modal, so the map stays usable beside it.
 */
export default function SimulationDetails() {
  const open = useUiStore((u) => u.simulationDetailsOpen);
  const setOpen = useUiStore((u) => u.setSimulationDetailsOpen);
  const s = useSimulationStore();
  const ringKm: number[] = useAppStore((a) => a.behavior?.distances) ?? [];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const running = s.status === "running";
  const result = s.result;
  const strategies = result
    ? (Object.entries(result.stats.strategies) as [StrategyId, number][]).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <aside
      aria-label="Simulation details"
      className="map-surface absolute z-20 top-2.5 right-2.5 bottom-8 left-2.5 sm:left-auto sm:w-[340px] flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-rule">
        <div className="flex items-center gap-1.5">
          <h2 className="m-0 text-[14px] font-semibold text-ink">Movement simulation</h2>
          <span className="text-[10px] font-medium text-orange-brand bg-orange-brand/10 rounded-full px-1.5 py-0.5 leading-none">
            Experimental
          </span>
        </div>
        <button
          onClick={() => setOpen(false)}
          aria-label="Close simulation details"
          className="-mr-1 p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
        >
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Section title="Settings">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className={fieldLabelClass}>Subjects</span>
                <select
                  value={s.agents}
                  disabled={running}
                  onChange={(e) => s.setAgents(Number(e.target.value))}
                  className={fieldClass}
                >
                  {AGENT_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n.toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={fieldLabelClass}>Hours missing</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  placeholder="Any"
                  disabled={running}
                  value={s.hoursElapsed ?? ""}
                  onChange={(e) =>
                    s.setHoursElapsed(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))
                  }
                  className={fieldClass}
                />
              </label>
            </div>
            <label className="block" title="Suggested assignments cover all mapped trail inside this ring before going to hotspots beyond it.">
              <span className={fieldLabelClass}>Assign all trail within</span>
              <select
                value={s.floodRing ?? "none"}
                disabled={running}
                onChange={(e) => s.setFloodRing(e.target.value === "none" ? null : Number(e.target.value))}
                className={fieldClass}
              >
                <option value="none">No ring (hotspots only)</option>
                {["25%", "50%", "75%"].map((label, i) => (
                  <option key={label} value={i}>
                    {label} ring{ringKm[i] ? ` (${ringKm[i].toFixed(1)} km)` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label
              className="flex items-start gap-2 text-[12px] text-charcoal cursor-pointer"
              title="Subjects who start on a trail follow the trail network and may leave it along the way, at junctions, at summits and where a trail ends. On the incident benchmark this does not yet beat plain cross-country movement."
            >
              <input
                type="checkbox"
                className="accent-ink mt-0.5"
                checked={s.walkTrails}
                disabled={running}
                onChange={(e) => s.setWalkTrails(e.target.checked)}
              />
              <span>
                Walk the trail network first{" "}
                <span className="text-warm-gray">(experimental, less accurate in testing)</span>
              </span>
            </label>
            {s.status === "error" && s.error && (
              <div className="text-[12px] text-orange-brand leading-snug">{s.error}</div>
            )}
            {result && s.stale && (
              <div className="flex items-start gap-1.5 text-[12px] text-orange-brand leading-snug">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                Inputs changed since this run. Run again to update.
              </div>
            )}
            <RunControls />
          </div>
        </Section>

        {result && (
          <Section title="Display">
            <div className="space-y-2">
              <ModeToggle />
              <label className="flex items-center gap-2 text-[12px] text-charcoal cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-ink"
                  checked={s.showTracks}
                  onChange={(e) => s.setShowTracks(e.target.checked)}
                />
                Show sample tracks
              </label>
              <label
                className={`flex items-center gap-2 text-[12px] cursor-pointer ${s.mode === "final" ? "text-charcoal" : "text-warm-gray"}`}
              >
                <input
                  type="checkbox"
                  className="accent-ink"
                  checked={s.showContours}
                  disabled={s.mode !== "final"}
                  onChange={(e) => s.setShowContours(e.target.checked)}
                />
                Outline the core and extent
              </label>
              {s.mode === "final" && s.showContours && (
                <ul className="m-0 pl-6 list-none space-y-1">
                  {result.contours.map((c, i) => (
                    <li key={c.level} className="flex items-center gap-2 text-[12px]" title={CONTOURS[i]?.description}>
                      <ContourSwatch index={i} />
                      <span className="text-charcoal">{CONTOURS[i]?.name}</span>
                      <span className="ml-auto text-warm-gray tabular-nums whitespace-nowrap">
                        {c.areaKm2.toFixed(1)} km²
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Section>
        )}

        {result && (
          <Section title="Suggested assignments">
            {result.assignments.length > 0 || result.flood ? (
              <>
                <Assignments />
                <p className="mt-2 mb-0 text-[11px] text-warm-gray leading-snug">
                  Hasty-team routes of up to 5 km from the LKP or a road. Close in, they cover all
                  mapped trail inside the chosen ring; beyond it, the trails where the most simulated
                  subjects ended. Times assume 3 km/h plus an hour per 600 m of climb. Roads are left
                  to vehicle patrols. Routes are included in GPX/KML exports.
                </p>
              </>
            ) : (
              <p className="m-0 text-[12px] text-slate-warm leading-snug">
                No trail routes to suggest: no mapped trail within reach of the LKP or a road held
                simulated subjects.
              </p>
            )}
          </Section>
        )}

        {result && result.warnings.length > 0 && (
          <Section title="Notes on this run">
            <ul className="m-0 p-0 list-none space-y-1.5">
              {result.warnings.map((w) => (
                <li key={w} className="flex items-start gap-1.5 text-[12px] text-slate-warm leading-snug">
                  <TriangleAlert size={12} className="mt-0.5 shrink-0 text-orange-brand" />
                  {w}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {result && (
          <Section title="Calibration">
            <div className={`${fieldLabelClass} mb-1`}>Distance from IPP (km)</div>
            <table className="w-full text-[12px] text-charcoal tabular-nums">
              <thead>
                <tr className="text-warm-gray">
                  <th className="text-left font-normal" />
                  {["25%", "50%", "75%", "95%"].map((q) => (
                    <th key={q} className="text-right font-normal">
                      {q}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Simulated</td>
                  {result.stats.distanceQuantilesKm.map((d, i) => (
                    <td key={i} className="text-right">
                      {d.toFixed(1)}
                    </td>
                  ))}
                </tr>
                <tr className="text-slate-warm">
                  <td>LPB</td>
                  {result.lpbDistancesKm.map((d, i) => (
                    <td key={i} className="text-right">
                      {d.toFixed(1)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </Section>
        )}

        {result && (
          <Section title="Strategies">
            <ul className="m-0 p-0 list-none space-y-0.5">
              {strategies.map(([id, count]) => (
                <li
                  key={id}
                  className="flex items-center gap-2 text-[12px] text-charcoal"
                  title={STRATEGIES[id].description}
                >
                  <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: STRATEGY_COLORS[id] }} />
                  <span className="flex-1">{STRATEGIES[id].label}</span>
                  <span className="text-warm-gray tabular-nums">{count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {result && result.stats.trail.startedOnRoute > 0 && (
          <Section title="On the trail network">
            <ul className="m-0 p-0 list-none space-y-0.5 text-[12px] text-charcoal">
              <StatRow label="Started on a trail or road" value={result.stats.trail.startedOnRoute} />
              {(Object.keys(DEPARTURE_LABELS) as DepartureCause[]).map((cause) => (
                <StatRow
                  key={cause}
                  label={`Left it ${DEPARTURE_LABELS[cause]}`}
                  value={result.stats.trail.departures[cause]}
                />
              ))}
              <StatRow label="Ended on or beside a trail or road" value={result.stats.trail.endedOnRoute} />
            </ul>
          </Section>
        )}

        {result && (
          <Section title="Run summary">
            <p className="m-0 text-[12px] text-slate-warm leading-relaxed">
              {Math.round(result.stats.endedNearRouteFraction * result.stats.agents).toLocaleString()} of{" "}
              {result.stats.agents.toLocaleString()} simulated subjects ended near a trail or road · avg{" "}
              {result.stats.meanPathKm.toFixed(1)} km walked ·{" "}
              {result.stats.stopReasons.fall > 0 &&
                `${result.stats.stopReasons.fall.toLocaleString()} fell on steep ground · `}
              {result.terrain.hasElevation ? "terrain" : "flat"} ·{" "}
              {(result.terrain.trailCells + result.terrain.roadCells).toLocaleString()} route cells
            </p>
          </Section>
        )}

        <Section title="About">
          <p className="m-0 text-[12px] text-slate-warm leading-snug">
            Simulates thousands of lost subjects walking over real terrain, trails and water,
            calibrated to the selected behavior&apos;s statistics. Trail segments where simulated
            subjects ended are ranked for hasty search.
          </p>
          <p className="mt-2 mb-0 text-[12px] text-orange-brand leading-snug">
            Experimental: movement rules are estimates and haven&apos;t been validated against real
            incidents. It shows where simulated subjects clustered, not probabilities. The distance
            rings stay on the map for reference.
          </p>
        </Section>
      </div>
    </aside>
  );
}

function StatRow({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex justify-between gap-2">
      <span>{label}</span>
      <span className="tabular-nums text-warm-gray">{value.toLocaleString()}</span>
    </li>
  );
}
