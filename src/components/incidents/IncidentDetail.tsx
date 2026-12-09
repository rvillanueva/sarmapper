import { ArrowLeft, ArrowUpRight } from "lucide-react";
import {
  OUTCOME_LABELS,
  PRECISION_LABELS,
  formatDistance,
  getBehaviorHierarchy,
  getCategoryLabel,
  getIncidentBearing,
  getIncidentDistance,
  getMapperHref,
  getSourceLabel,
  type Incident,
  type IncidentPoint,
} from "../../services/incidents/Incident";
import IncidentTags from "./IncidentTags";
import { INCIDENT_COLORS } from "../../services/incidents/IncidentsLayer";
import { ghostButtonClass, primaryButtonClass, sectionLabelClass } from "../ui";

interface IncidentDetailProps {
  incident: Incident;
  onBack: () => void;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function compass(bearing: number) {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

const linkClass =
  "text-ink underline decoration-rule-strong underline-offset-[3px] hover:decoration-orange-brand transition-colors";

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
        <div className={sectionLabelClass}>{label}</div>
        <div className="mt-0.5 text-[13px] leading-snug text-charcoal">
          {point.description}
        </div>
        <div className="mt-1 font-mono text-[11px] text-slate-warm">
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)} · ±
          {formatDistance(point.uncertaintyM)}
        </div>
        <div className="text-[11.5px] text-warm-gray">
          {PRECISION_LABELS[point.precision]}
        </div>
      </div>
    </div>
  );
}

export default function IncidentDetail({ incident, onBack }: IncidentDetailProps) {
  const color =
    incident.outcome === "found_alive"
      ? INCIDENT_COLORS.alive
      : INCIDENT_COLORS.deceased;
  const subjectDetails = [
    incident.subjectAge != null ? `Age ${incident.subjectAge}` : null,
    incident.groupSize > 1 ? `Group of ${incident.groupSize}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className="px-4 pt-2 pb-6">
      <button type="button" onClick={onBack} className={`${ghostButtonClass} -ml-3`}>
        <ArrowLeft size={14} strokeWidth={1.75} />
        All incidents
      </button>

      <h2 className="m-0 mt-2 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-ink">
        {incident.locationName}
      </h2>
      <div className="mt-0.5 text-[13px] text-slate-warm">
        {incident.region} · {incident.dateMissing}
      </div>

      <div className="mt-4 flex items-end justify-between border-y border-rule py-3">
        <div>
          <div className="text-[22px] font-semibold leading-none tracking-[-0.01em] text-ink">
            {formatDistance(getIncidentDistance(incident))}{" "}
            <span className="text-[13px] font-medium text-slate-warm">
              {compass(getIncidentBearing(incident))}
            </span>
          </div>
          <div className={`${sectionLabelClass} mt-1.5`}>
            Last known point to find
          </div>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-medium" style={{ color }}>
            {OUTCOME_LABELS[incident.outcome]}
          </div>
          <div className={`${sectionLabelClass} mt-1.5`}>{incident.dateFound}</div>
        </div>
      </div>

      <div className="mt-3">
        <IncidentTags incident={incident} />
      </div>
      {subjectDetails && (
        <div className="mt-3 text-[12.5px] font-medium text-slate-warm">
          {subjectDetails}
        </div>
      )}
      <p className="m-0 mt-2 text-[13.5px] leading-relaxed text-charcoal">
        {incident.summary}
      </p>

      <div className="mt-5 space-y-4">
        <PointRow
          label="Last known point"
          point={incident.lkp}
          marker={
            <span
              className="mx-0.5 inline-block h-2 w-2 rounded-full"
              style={{ border: `2px solid ${color}` }}
            />
          }
        />
        <PointRow
          label="Found"
          point={incident.found}
          marker={
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ border: `3px solid ${color}` }}
            />
          }
        />
      </div>

      {incident.notes && (
        <div className="mt-5">
          <div className={sectionLabelClass}>Notes</div>
          <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-slate-warm">
            {incident.notes}
          </p>
        </div>
      )}

      <a
        href={getMapperHref(incident)}
        className={`${primaryButtonClass} mt-5 w-full no-underline`}
      >
        Plan from last known point
        <ArrowUpRight size={14} strokeWidth={1.75} />
      </a>
      <div className="mt-1.5 text-[12px] leading-snug text-warm-gray">
        Opens the planning map here with the{" "}
        {getCategoryLabel(getBehaviorHierarchy(incident)[0])} profile.
      </div>

      <div className={`${sectionLabelClass} mt-5`}>Sources</div>
      <ul className="m-0 mt-1 list-none space-y-1 p-0">
        {incident.sources.map((source) => (
          <li key={source.url} className="text-[13px] leading-snug">
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              {getSourceLabel(source)}
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}
