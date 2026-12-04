import { useAppStore } from "../store/appStore";
import searchMap from "../store/searchMap";
import { incidents } from "../services/incidents/incidents";
import {
  OUTCOME_LABELS,
  formatDistance,
  getCategoryLabel,
  getIncidentDistance,
} from "../services/incidents/Incident";
import { INCIDENT_COLORS } from "../services/incidents/IncidentsLayer";

interface IncidentListProps {
  onSelect: () => void;
}

export default function IncidentList({ onSelect }: IncidentListProps) {
  const visible = useAppStore((s) => s.incidentsVisible);
  const selectedId = useAppStore((s) => s.selectedIncidentId);

  return (
    <div>
      <p className="text-[13.5px] text-slate-warm leading-relaxed font-light m-0">
        Publicly documented search and rescue missions, with the last known
        point and the location where the subject was found inferred from
        published reports. Positions are approximate.
      </p>
      <label className="mt-4 flex items-center gap-2.5 cursor-pointer text-[13px] text-charcoal">
        <input
          type="checkbox"
          checked={visible}
          onChange={(e) => searchMap.setIncidentsVisible(e.target.checked)}
          className="accent-[#e25b2a] cursor-pointer"
        />
        Show incidents on map
      </label>
      <div className="mt-4 font-mono text-[10px] tracking-[0.18em] uppercase text-warm-gray">
        {incidents.length} incidents
      </div>
      <ul className="mt-2 border-t border-rule">
        {incidents.map((incident) => {
          const active = incident.id === selectedId;
          return (
            <li key={incident.id} className="border-b border-rule">
              <button
                type="button"
                onClick={() => {
                  searchMap.selectIncident(incident.id);
                  onSelect();
                }}
                aria-current={active ? "true" : undefined}
                className={`flex w-full items-start gap-3 px-2 py-2.5 text-left cursor-pointer transition-colors ${
                  active ? "bg-silver-light" : "hover:bg-snow"
                }`}
              >
                <span
                  aria-hidden
                  className="mt-[5px] inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    background:
                      incident.outcome === "found_alive"
                        ? INCIDENT_COLORS.alive
                        : INCIDENT_COLORS.deceased,
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-serif text-[15px] text-ink leading-tight">
                    {incident.subject}
                  </span>
                  <span className="mt-0.5 block text-[12px] text-slate-warm leading-snug">
                    {incident.locationName}, {incident.region}
                  </span>
                  <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.12em] text-warm-gray">
                    {incident.dateMissing.slice(0, 4)} ·{" "}
                    {getCategoryLabel(incident.category)} ·{" "}
                    {OUTCOME_LABELS[incident.outcome]}
                  </span>
                </span>
                <span className="shrink-0 pt-0.5 font-mono text-[11px] text-charcoal tabular-nums">
                  {formatDistance(getIncidentDistance(incident))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
