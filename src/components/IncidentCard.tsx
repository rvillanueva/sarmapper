import { X } from "lucide-react";
import { useAppStore } from "../store/appStore";
import searchMap from "../store/searchMap";
import { getIncidentById } from "../services/incidents/incidents";
import {
  OUTCOME_LABELS,
  PRECISION_LABELS,
  formatDistance,
  getBehaviorHierarchy,
  getCategoryLabel,
  getIncidentBearing,
  getIncidentDistance,
  getSourceLabel,
  type Incident,
  type IncidentPoint,
} from "../services/incidents/Incident";
import { INCIDENT_COLORS } from "../services/incidents/IncidentsLayer";

interface IncidentCardProps {
  /** Applies the incident's behavior profile and places the IPP at its LKP. */
  onAnalyze: (incident: Incident) => void;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function compass(bearing: number) {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

const labelClass =
  "font-mono text-[9px] uppercase tracking-[0.14em] text-warm-gray";

function PointRow({
  label,
  point,
  marker,
}: {
  label: string;
  point: IncidentPoint;
  marker: React.ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <span aria-hidden className="mt-[3px] shrink-0">
        {marker}
      </span>
      <div className="min-w-0">
        <div className={labelClass}>{label}</div>
        <div className="text-[12.5px] text-charcoal leading-snug">
          {point.description}
        </div>
        <div className="mt-0.5 font-mono text-[10px] text-slate-warm">
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)} · ±
          {formatDistance(point.uncertaintyM)}
        </div>
        <div className="font-mono text-[9px] uppercase tracking-[0.1em] text-warm-gray">
          {PRECISION_LABELS[point.precision]}
        </div>
      </div>
    </div>
  );
}

export default function IncidentCard({ onAnalyze }: IncidentCardProps) {
  const selectedId = useAppStore((s) => s.selectedIncidentId);
  const incident = getIncidentById(selectedId);
  if (!incident) return null;

  const color =
    incident.outcome === "found_alive"
      ? INCIDENT_COLORS.alive
      : INCIDENT_COLORS.deceased;
  const subjectDetails = [
    incident.subjectAge != null ? `Age ${incident.subjectAge}` : null,
    incident.groupSize > 1 ? `Group of ${incident.groupSize}` : null,
    getCategoryLabel(incident.category),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      aria-label={`Incident: ${incident.locationName}`}
      className="absolute bottom-7 left-2 z-10 flex max-h-[calc(100%-180px)] w-[300px] max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-lg bg-white shadow-[0_1px_4px_rgba(0,0,0,0.06),0_0_0_1px_var(--plk-rule-strong)]"
    >
      <div className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
        <div className="min-w-0">
          <div className={labelClass}>
            Incident · {incident.dateMissing}
          </div>
          <h2 className="m-0 mt-0.5 font-serif text-[17px] font-normal text-ink leading-tight">
            {incident.locationName}
          </h2>
          <div className="mt-0.5 text-[12px] text-slate-warm leading-snug">
            {incident.region}
          </div>
        </div>
        <button
          onClick={() => searchMap.selectIncident(null)}
          aria-label="Close incident"
          className="p-0.5 rounded-sm text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>

      <div className="overflow-y-auto px-3 pb-3">
        <div className="flex items-baseline justify-between border-y border-rule py-2">
          <div>
            <div className="font-serif text-[20px] text-ink leading-none">
              {formatDistance(getIncidentDistance(incident))}{" "}
              <span className="font-mono text-[11px] text-slate-warm">
                {compass(getIncidentBearing(incident))}
              </span>
            </div>
            <div className={labelClass + " mt-1"}>Last known → found</div>
          </div>
          <div className="text-right">
            <div className="text-[12.5px] font-normal" style={{ color }}>
              {OUTCOME_LABELS[incident.outcome]}
            </div>
            <div className={labelClass + " mt-1"}>{incident.dateFound}</div>
          </div>
        </div>

        <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-slate-warm">
          {subjectDetails}
        </div>
        <p className="m-0 mt-2 text-[12.5px] text-charcoal leading-relaxed">
          {incident.summary}
        </p>

        <div className="mt-3 space-y-2.5">
          <PointRow
            label="Last known point"
            point={incident.lkp}
            marker={
              <span
                className="inline-block h-3 w-3 rounded-full bg-white"
                style={{ border: `2.5px solid ${color}` }}
              />
            }
          />
          <PointRow
            label="Found"
            point={incident.found}
            marker={
              <span
                className="inline-block h-3 w-3 rounded-full"
                style={{ background: color }}
              />
            }
          />
        </div>

        {incident.notes && (
          <p className="m-0 mt-3 text-[11.5px] text-slate-warm leading-relaxed">
            <span className={labelClass}>Note — </span>
            {incident.notes}
          </p>
        )}

        <button
          type="button"
          onClick={() => onAnalyze(incident)}
          className="mt-3 w-full px-3 py-2 rounded-sm bg-ink text-white font-mono text-[10px] uppercase tracking-[0.14em] hover:bg-charcoal transition-colors cursor-pointer"
        >
          Model from last known point
        </button>
        <div className="mt-1 text-[10.5px] text-warm-gray leading-snug">
          Places the planning point here using the{" "}
          {getCategoryLabel(getBehaviorHierarchy(incident)[0])} profile.
        </div>

        <div className={labelClass + " mt-3"}>Sources</div>
        <ul className="m-0 mt-1 list-none space-y-1 p-0">
          {incident.sources.map((source) => (
            <li key={source.url} className="text-[11.5px] leading-snug">
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-orange-brand hover:text-charcoal transition-colors"
              >
                {getSourceLabel(source)}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
