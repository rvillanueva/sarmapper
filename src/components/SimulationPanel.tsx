import { useState } from "react";
import { Dices, X, Play, Square, Trash2, TriangleAlert } from "lucide-react";
import { useSimulationStore } from "../store/simulationStore";
import { STRATEGIES, type StrategyId } from "../services/simulation/strategies";
import { STRATEGY_COLORS } from "../services/simulation/SimulationLayer";

const cardClass =
  "bg-white rounded-lg shadow-[0_1px_4px_rgba(0,0,0,0.06),0_0_0_1px_var(--plk-rule-strong)]";
const eyebrowClass = "font-mono text-[10px] tracking-[0.18em] uppercase text-warm-gray";
const fieldLabelClass = "font-mono text-[9px] uppercase tracking-[0.14em] text-warm-gray";
const AGENT_OPTIONS = [1000, 2500, 5000, 10000];

function pct(v: number) {
  return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
}

export default function SimulationPanel() {
  const [open, setOpen] = useState(false);
  const s = useSimulationStore();
  const running = s.status === "running";

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Open movement simulation"
        title="Movement simulation (experimental)"
        className={`flex items-center justify-center h-[29px] w-[29px] ${cardClass} text-charcoal hover:bg-snow cursor-pointer transition-colors ${
          s.result ? "text-orange-brand" : ""
        }`}
      >
        <Dices size={14} strokeWidth={1.75} />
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
    <div className={`${cardClass} w-[284px] max-h-full overflow-y-auto`}>
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex items-center gap-1.5">
          <div className={`${eyebrowClass} whitespace-nowrap`}>Movement Simulation</div>
          <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-orange-brand border border-orange-brand/40 rounded-sm px-1 py-px leading-none">
            Experimental
          </span>
        </div>
        <button
          onClick={() => setOpen(false)}
          aria-label="Close simulation panel"
          className="p-0.5 rounded-sm text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
        >
          <X size={12} strokeWidth={1.5} />
        </button>
      </div>

      <div className="px-3 pb-3 space-y-2.5">
        <p className="text-[11px] text-slate leading-snug m-0">
          Simulates thousands of lost subjects walking over real terrain, trails and water,
          calibrated to the selected behavior's statistics.
        </p>
        <p className="text-[11px] text-orange-brand leading-snug m-0">
          Experimental: movement rules are estimates and haven't been validated against real
          incidents. Use alongside the distance rings, not instead of them.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className={fieldLabelClass}>Subjects</span>
            <select
              value={s.agents}
              disabled={running}
              onChange={(e) => s.setAgents(Number(e.target.value))}
              className="mt-0.5 w-full border border-rule rounded-sm px-1.5 py-1 text-[12px] text-charcoal bg-white"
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
              className="mt-0.5 w-full border border-rule rounded-sm px-1.5 py-1 text-[12px] text-charcoal bg-white"
            />
          </label>
        </div>

        {running ? (
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-charcoal">{s.message}</span>
              <button
                onClick={s.cancel}
                className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.12em] text-warm-gray hover:text-charcoal cursor-pointer"
              >
                <Square size={9} /> Cancel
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
              className="flex-1 flex items-center justify-center gap-1.5 bg-ink text-white rounded-sm px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] hover:bg-charcoal cursor-pointer transition-colors"
            >
              <Play size={10} /> {result ? "Run again" : "Run simulation"}
            </button>
            {result && (
              <button
                onClick={s.clear}
                aria-label="Clear simulation"
                className="flex items-center justify-center px-2 border border-rule rounded-sm text-warm-gray hover:text-charcoal hover:bg-snow cursor-pointer"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        )}

        {s.status === "error" && s.error && (
          <div className="text-[11px] text-orange-brand leading-snug">{s.error}</div>
        )}

        {result && (
          <>
            {s.stale && (
              <div className="flex items-start gap-1.5 text-[11px] text-orange-brand leading-snug">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                Inputs changed since this run. Run again to update.
              </div>
            )}
            {result.warnings.map((w) => (
              <div key={w} className="flex items-start gap-1.5 text-[11px] text-slate leading-snug">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                {w}
              </div>
            ))}

            <div className="flex rounded-sm border border-rule overflow-hidden">
              {(
                [
                  ["final", "Found location"],
                  ["paths", "Travel corridors"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => s.setMode(mode)}
                  className={`flex-1 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] cursor-pointer transition-colors ${
                    s.mode === mode ? "bg-ink text-white" : "bg-white text-charcoal hover:bg-snow"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[11px] text-charcoal cursor-pointer">
              <input
                type="checkbox"
                checked={s.showTracks}
                onChange={(e) => s.setShowTracks(e.target.checked)}
              />
              Show sample tracks
            </label>

            <div>
              <div className={`${fieldLabelClass} mb-1`}>Hotspots · probability of area</div>
              {result.hotspots.length === 0 ? (
                <div className="text-[11px] text-slate">No distinct hotspots.</div>
              ) : (
                <ol className="m-0 p-0 list-none space-y-0.5">
                  {result.hotspots.map((h) => (
                    <li key={h.rank}>
                      <button
                        onClick={() => s.selectHotspot(h.rank, true)}
                        aria-pressed={s.selectedRank === h.rank}
                        className={`w-full flex items-center gap-2 px-1 py-0.5 rounded-sm cursor-pointer text-left ${
                          s.selectedRank === h.rank ? "bg-silver-light" : "hover:bg-snow"
                        }`}
                      >
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-ink text-white font-mono text-[9px]">
                          {h.rank}
                        </span>
                        <span className="text-[12px] text-charcoal flex-1">
                          {pct(h.probability)}
                        </span>
                        <span className="font-mono text-[10px] text-warm-gray">
                          {h.areaKm2.toFixed(1)} km²
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <details>
              <summary
                className={`${fieldLabelClass} cursor-pointer select-none hover:text-charcoal`}
              >
                Details · calibration &amp; strategies
              </summary>
              <div className="mt-2 space-y-2.5">
                <div>
                  <div className={`${fieldLabelClass} mb-1`}>Distance from IPP (km)</div>
                  <table className="w-full text-[11px] text-charcoal">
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
                      <tr className="text-slate">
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
                  <div className={`${fieldLabelClass} mb-1`}>Strategies</div>
                  <ul className="m-0 p-0 list-none space-y-0.5">
                    {strategies.map(([id, count]) => (
                      <li
                        key={id}
                        className="flex items-center gap-2 text-[11px] text-charcoal"
                        title={STRATEGIES[id].description}
                      >
                        <span
                          aria-hidden
                          className="inline-block h-0.5 w-3"
                          style={{ background: STRATEGY_COLORS[id] }}
                        />
                        <span className="flex-1">{STRATEGIES[id].label}</span>
                        <span className="font-mono text-[10px] text-warm-gray">
                          {pct(count / result.stats.agents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-2 border-t border-rule font-mono text-[9px] uppercase tracking-[0.1em] text-warm-gray leading-relaxed">
                  {pct(result.stats.endedNearRouteFraction)} end near a trail or road · avg{" "}
                  {result.stats.meanPathKm.toFixed(1)} km walked ·{" "}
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
