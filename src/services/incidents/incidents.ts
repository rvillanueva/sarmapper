import data from '../../data/incidents.json';
import type { Incident } from './Incident';

/** Publicly documented SAR incidents, newest first. */
export const incidents: Incident[] = (data as Incident[])
  .slice()
  .sort((a, b) => b.dateMissing.localeCompare(a.dateMissing));

const byId = new Map(incidents.map((incident) => [incident.id, incident]));

export function getIncidentById(id: string | null | undefined): Incident | undefined {
  return id ? byId.get(id) : undefined;
}
