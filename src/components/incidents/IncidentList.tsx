import { ChevronRight } from "lucide-react";
import {
  OUTCOME_LABELS,
  formatDistance,
  getCategoryLabel,
  getIncidentDistance,
  type Incident,
} from "../../services/incidents/Incident";
import { INCIDENT_COLORS } from "../../services/incidents/IncidentsLayer";

interface IncidentListProps {
  incidents: Incident[];
  onSelect: (id: string) => void;
}

export default function IncidentList({ incidents, onSelect }: IncidentListProps) {
  return (
    <div>
      <div className="px-4 pt-4 pb-3">
        <h2 className="m-0 text-[17px] font-semibold tracking-[-0.01em] text-ink">
          Incidents
        </h2>
        <p className="m-0 mt-1 text-[13px] leading-relaxed text-slate-warm">
          Publicly documented search and rescue missions. The last known point
          and the location where the subject was found are inferred from
          published reports, so positions are approximate.
        </p>
        <div className="mt-3 text-[12px] font-medium text-slate-warm">
          {incidents.length} incidents
        </div>
      </div>
      <ul className="m-0 list-none border-t border-rule p-0">
        {incidents.map((incident) => (
          <li key={incident.id} className="border-b border-rule">
            <button
              type="button"
              onClick={() => onSelect(incident.id)}
              className="group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-snow"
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
                <span className="block text-[14px] font-medium leading-snug text-ink">
                  {incident.locationName}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-warm">
                  {incident.region} · {incident.dateMissing.slice(0, 4)}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-warm-gray">
                  {getCategoryLabel(incident.category)} ·{" "}
                  {OUTCOME_LABELS[incident.outcome]}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 pt-0.5 text-[12.5px] tabular-nums text-charcoal">
                {formatDistance(getIncidentDistance(incident))}
                <ChevronRight
                  size={14}
                  strokeWidth={1.75}
                  className="text-warm-gray transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
