import { Dices, X, Play, Square, Trash2, TriangleAlert } from "lucide-react";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { STRATEGIES, type StrategyId } from "../services/simulation/strategies";
import { SEGMENT_COLOR, STRATEGY_COLORS } from "../services/simulation/SimulationLayer";
import type { DepartureCause } from "../services/simulation/engine";

const DEPARTURE_LABELS: Record<DepartureCause, string> = {
  enRoute: "along the way",
  junction: "at a junction",
  highPoint: "at a summit or high point",
  deadEnd: "where the trail ends",
};

const cardClass = "map-surface";
const fieldLabelClass = "text-[12px] font-medium text-slate-warm";
const fieldClass =
  "mt-1 w-full rounded-md border border-rule-strong bg-white px-2 py-1.5 text-[13px] text-ink outline-none focus:border-charcoal disabled:opacity-60";
const AGENT_OPTIONS = [1000, 2500, 5000, 10000];

export default function SimulationPanel() {
  const open = useUiStore((u) => u.simulationPanelOpen);
  const setOpen = useUiStore((u) => u.setSimulationPanelOpen);
  const s = useSimulationStore();
  const running = s.status === "running";

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Open movement simulation"
        title="Movement simulation (experimental)"
        className={`flex shrink-0 items-center justify-center h-8 w-8 ${cardClass} text-charcoal hover:text-ink cursor-pointer transition-colors ${
          s.result ? "text-orange-brand" : ""
        }`}
      >
        <Dices size={16} strokeWidth={1.75} />
      </button>
    );
  }

  const result = s.result;
  const strategies = result
    ? (Object.entries(result.stats.strategies) as [StrategyId, number][]).sort(
        (a, b) => b[1] - a[1],
      )
    : [];

  return (
    <div className={`${cardClass} w-[288px] max-h-full overflow-y-auto`}>
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <div className="flex items-center gap-1.5">
          <div className="text-[13px] font-semibold text-ink whitespace-nowrap">Movement simulation</div>
          <span className="text-[10px] font-medium text-orange-brand bg-orange-brand/10 rounded-full px-1.5 py-0.5 leading-none">
            Experimental
          </span>
        </div>
        <button
          onClick={() => setOpen(false)}
          aria-label="Close simulation panel"
          className="-mr-1 p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-3.5 pb-3.5 space-y-3">
        <p className="text-[12px] text-slate-warm leading-snug m-0">
          Simulates thousands of lost subjects walking over real terrain, trails and water,
          calibrated to the selected behavior's statistics. Trail segments where simulated
          subjects ended are ranked for hasty search.
        </p>
        <p className="text-[12px] text-orange-brand leading-snug m-0">
          Experimental: movement rules are estimates and haven't been validated against real
          incidents. It shows where simulated subjects clustered, not probabilities. The
          distance rings stay on the map for reference.
        </p>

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
                s.setHoursElapsed(
                  e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
                )
              }
              className={fieldClass}
            />
          </label>
        </div>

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

        {running ? (
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-charcoal">{s.message}</span>
              <button
                onClick={s.cancel}
                className="flex items-center gap-1 text-[12px] font-medium text-slate-warm hover:text-ink cursor-pointer"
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
        ) : (
          <div className="flex gap-2">
            <button
              onClick={() => s.run()}
              className="flex-1 flex items-center justify-center gap-1.5 bg-ink text-white rounded-md px-3 py-2 text-[13px] font-medium hover:bg-charcoal cursor-pointer transition-colors"
            >
              <Play size={13} /> {result ? "Run again" : "Run simulation"}
            </button>
            {result && (
              <button
                onClick={s.clear}
                aria-label="Clear simulation"
                className="flex items-center justify-center px-2.5 border border-rule-strong rounded-md text-slate-warm hover:text-ink hover:bg-snow cursor-pointer"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        )}

        {s.status === "error" && s.error && (
          <div className="text-[12px] text-orange-brand leading-snug">{s.error}</div>
        )}

        {result && (
          <>
            {s.stale && (
              <div className="flex items-start gap-1.5 text-[12px] text-orange-brand leading-snug">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                Inputs changed since this run. Run again to update.
              </div>
            )}
            {result.warnings.map((w) => (
              <div key={w} className="flex items-start gap-1.5 text-[12px] text-slate-warm leading-snug">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                {w}
              </div>
            ))}

            <div className="flex gap-0.5 rounded-md bg-silver-light p-0.5">
              {(
                [
                  ["final", "Found location"],
                  ["paths", "Travel corridors"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => s.setMode(mode)}
                  className={`flex-1 px-2 py-1 rounded-[5px] text-[12px] font-medium cursor-pointer transition-colors ${
                    s.mode === mode
                      ? "bg-white text-ink shadow-[0_1px_2px_rgba(26,24,22,0.12)]"
                      : "text-slate-warm hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[12px] text-charcoal cursor-pointer">
              <input
                type="checkbox"
                className="accent-ink"
                checked={s.showTracks}
                onChange={(e) => s.setShowTracks(e.target.checked)}
              />
              Show sample tracks
            </label>

            <div>
              <div className={`${fieldLabelClass} mb-1`}>Hotspots (ranked by simulated density)</div>
              {result.hotspots.length === 0 ? (
                <div className="text-[12px] text-slate-warm">No distinct hotspots.</div>
              ) : (
                <ol className="m-0 p-0 list-none space-y-0.5">
                  {result.hotspots.map((h) => (
                    <li key={h.rank}>
                      <button
                        onClick={() => s.selectHotspot(h.rank, true)}
                        aria-pressed={s.selectedRank === h.rank}
                        className={`w-full flex items-center gap-2 px-1.5 py-1 rounded-md cursor-pointer text-left ${
                          s.selectedRank === h.rank ? "bg-silver-light" : "hover:bg-snow"
                        }`}
                      >
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-ink text-white text-[10px] font-semibold">
                          {h.rank}
                        </span>
                        <span className="text-[13px] text-ink tabular-nums flex-1">
                          {h.areaKm2.toFixed(1)} km²
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {result.trailSegments.length > 0 && (
              <div>
                <div className={`${fieldLabelClass} mb-1`}>
                  Trail segments (ranked by simulated subjects ending on or beside them)
                </div>
                <ol className="m-0 p-0 list-none space-y-0.5">
                  {result.trailSegments.slice(0, 8).map((sg) => (
                    <li key={sg.rank}>
                      <button
                        onClick={() => s.selectSegment(sg.rank, true)}
                        aria-pressed={s.selectedSegment === sg.rank}
                        className={`w-full flex items-center gap-2 px-1.5 py-1 rounded-md cursor-pointer text-left ${
                          s.selectedSegment === sg.rank ? "bg-silver-light" : "hover:bg-snow"
                        }`}
                      >
                        <span
                          className="inline-flex h-4 min-w-6 px-1 items-center justify-center rounded-full text-white text-[10px] font-semibold"
                          style={{ background: SEGMENT_COLOR }}
                        >
                          T{sg.rank}
                        </span>
                        <span className="text-[13px] text-ink flex-1 truncate">
                          {sg.name ?? (sg.kind === "road" ? "Road" : "Unnamed trail")}
                        </span>
                        <span className="text-[12px] text-warm-gray tabular-nums">
                          {sg.lengthKm.toFixed(1)} km
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <details>
              <summary
                className={`${fieldLabelClass} cursor-pointer select-none hover:text-charcoal`}
              >
                Calibration and strategies
              </summary>
              <div className="mt-2 space-y-2.5">
                <div>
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
                </div>

                <div>
                  <div className={`${fieldLabelClass} mb-1`}>Strategies (simulated subjects)</div>
                  <ul className="m-0 p-0 list-none space-y-0.5">
                    {strategies.map(([id, count]) => (
                      <li
                        key={id}
                        className="flex items-center gap-2 text-[12px] text-charcoal"
                        title={STRATEGIES[id].description}
                      >
                        <span
                          aria-hidden
                          className="inline-block h-0.5 w-3"
                          style={{ background: STRATEGY_COLORS[id] }}
                        />
                        <span className="flex-1">{STRATEGIES[id].label}</span>
                        <span className="text-[12px] text-warm-gray tabular-nums">
                          {count.toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {result.stats.trail.startedOnRoute > 0 && (
                  <div>
                    <div className={`${fieldLabelClass} mb-1`}>On the trail network</div>
                    <ul className="m-0 p-0 list-none space-y-0.5 text-[12px] text-charcoal">
                      <li className="flex justify-between">
                        <span>Started on a trail or road</span>
                        <span className="tabular-nums text-warm-gray">
                          {result.stats.trail.startedOnRoute.toLocaleString()}
                        </span>
                      </li>
                      {(Object.keys(DEPARTURE_LABELS) as DepartureCause[]).map((cause) => (
                        <li key={cause} className="flex justify-between">
                          <span>Left it {DEPARTURE_LABELS[cause]}</span>
                          <span className="tabular-nums text-warm-gray">
                            {result.stats.trail.departures[cause].toLocaleString()}
                          </span>
                        </li>
                      ))}
                      <li className="flex justify-between">
                        <span>Ended on or beside a trail or road</span>
                        <span className="tabular-nums text-warm-gray">
                          {result.stats.trail.endedOnRoute.toLocaleString()}
                        </span>
                      </li>
                    </ul>
                  </div>
                )}

                <div className="pt-2 border-t border-rule text-[11px] text-warm-gray leading-relaxed">
                  {Math.round(
                    result.stats.endedNearRouteFraction * result.stats.agents,
                  ).toLocaleString()}{" "}
                  of {result.stats.agents.toLocaleString()} simulated subjects ended near a trail
                  or road · avg{" "}
                  {result.stats.meanPathKm.toFixed(1)} km walked ·{" "}
                  {result.stats.stopReasons.fall > 0 &&
                    `${result.stats.stopReasons.fall.toLocaleString()} fell on steep ground · `}
                  {result.terrain.hasElevation ? "terrain" : "flat"} ·{" "}
                  {(result.terrain.trailCells + result.terrain.roadCells).toLocaleString()} route
                  cells
                </div>
              </div>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
