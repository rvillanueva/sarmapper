import { getIncidentTags, type Incident } from "../../services/incidents/Incident";

/** Behavior, terrain and time-missing chips for an incident. */
export default function IncidentTags({ incident }: { incident: Incident }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {getIncidentTags(incident).map((tag) => (
        <span
          key={tag.label}
          title={tag.label}
          className="rounded-full bg-silver-light px-2 py-0.5 text-[11.5px] leading-snug text-charcoal"
        >
          <span className="sr-only">{tag.label}: </span>
          {tag.value}
        </span>
      ))}
    </span>
  );
}
