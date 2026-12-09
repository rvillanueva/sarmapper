import { getDistance } from 'geolib';
import LngLat from '../LngLat';
import { names } from '../../data/behaviors';

export type IncidentOutcome = 'found_alive' | 'found_deceased';

export type IncidentPointType =
  | 'trailhead_vehicle'
  | 'last_sighting'
  | 'campsite'
  | 'cell_ping'
  | 'residence'
  | 'subject_found'
  | 'other';

/**
 * How a point's coordinates were obtained, from most to least reliable:
 * - published_coordinates: coordinates stated in a cited source
 * - named_feature: a cited source names a geographic feature, located via a gazetteer
 * - estimated_from_description: placed from a narrative description (e.g. "1 mile NE of X")
 */
export type IncidentPointPrecision =
  | 'published_coordinates'
  | 'named_feature'
  | 'estimated_from_description';

export interface IncidentPoint {
  lat: number;
  lng: number;
  type: IncidentPointType;
  description: string;
  precision: IncidentPointPrecision;
  /** Honest radius of uncertainty around the point, in metres. */
  uncertaintyM: number;
  /** How the coordinates were derived (source / gazetteer). */
  derivation: string;
}

export interface IncidentSource {
  title: string;
  url: string;
}

export interface Incident {
  id: string;
  subject: string;
  subjectAge: number | null;
  subjectSex: 'M' | 'F' | null;
  groupSize: number;
  /** Lost-person category; a key of the behavior profiles where one applies, else "other". */
  category: string;
  environment: 'temperate' | 'dry' | 'urban';
  terrain: 'mtn' | 'flat';
  /** ISO date; may be truncated to YYYY-MM or YYYY when only that is known. */
  dateMissing: string;
  dateFound: string;
  outcome: IncidentOutcome;
  locationName: string;
  region: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  /** Last known point / point last seen / initial planning point. */
  lkp: IncidentPoint;
  /** Where the subject was located. */
  found: IncidentPoint;
  /** Distance between LKP and find as stated by a source, if any. */
  reportedDistance: string | null;
  summary: string;
  notes: string;
  sources: IncidentSource[];
}

export const OUTCOME_LABELS: Record<IncidentOutcome, string> = {
  found_alive: 'Found alive',
  found_deceased: 'Found deceased',
};

export const PRECISION_LABELS: Record<IncidentPointPrecision, string> = {
  published_coordinates: 'Published coordinates',
  named_feature: 'Named feature',
  estimated_from_description: 'Estimated from description',
};

const POINT_TYPES: IncidentPointType[] = [
  'trailhead_vehicle',
  'last_sighting',
  'campsite',
  'cell_ping',
  'residence',
  'subject_found',
  'other',
];

const DATE_PATTERN = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** Straight-line distance from the LKP to the find location, in metres. */
export function getIncidentDistance(incident: Incident): number {
  return getDistance(
    { latitude: incident.lkp.lat, longitude: incident.lkp.lng },
    { latitude: incident.found.lat, longitude: incident.found.lng },
  );
}

/** Bearing from the LKP to the find location, in degrees from north. */
export function getIncidentBearing(incident: Incident): number {
  return new LngLat(incident.lkp).getBearingTo(incident.found);
}

export function getCategoryLabel(category: string): string {
  const profiles = names.profiles as Record<string, string>;
  return profiles[category] ?? 'Other';
}

/** Behavior profile lookup keys (profile, environment, terrain) for an incident. */
export function getBehaviorHierarchy(incident: Incident): string[] {
  const profiles = names.profiles as Record<string, string>;
  const profile = incident.category in profiles ? incident.category : 'hiker';
  return [profile, incident.environment, incident.terrain];
}

/**
 * Name-like words from an incident's `subject`. Names are kept in the data for
 * reference but must not appear in any text shown in the app.
 */
export function getSubjectNameTokens(incident: Incident): string[] {
  const place = `${incident.locationName} ${incident.region}`;
  return (incident.subject.match(/\p{Lu}[\p{L}-]{2,}/gu) ?? []).filter(
    (word) => !place.includes(word),
  );
}

/** The free text shown in the app for an incident. */
export function getDisplayedText(incident: Incident): string {
  return [
    incident.locationName,
    incident.region,
    incident.summary,
    incident.notes,
    incident.lkp.description,
    incident.found.description,
  ].join('\n');
}

/** Short publisher label for a source link, e.g. "nps.gov". */
export function getSourceLabel(source: IncidentSource): string {
  try {
    return new URL(source.url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

/** Link that opens the planning map with the IPP at the incident's LKP and its behavior profile. */
export function getMapperHref(incident: Incident): string {
  const ipp = `${incident.lkp.lng.toFixed(6)},${incident.lkp.lat.toFixed(6)}`;
  return `/?ipp=${ipp}&b=${getBehaviorHierarchy(incident).join(',')}`;
}

export function getTerrainLabel(incident: Incident): string {
  return `${names.environments[incident.environment]} · ${names.terrain[incident.terrain]}`;
}

function parsePartialDate(value: string): { time: number; exact: boolean } {
  const [year, month, day] = value.split('-').map(Number);
  // Truncated dates are taken at the middle of the period they cover.
  return {
    time: Date.UTC(year, (month ?? 7) - 1, day ?? (month ? 15 : 1)),
    exact: day !== undefined,
  };
}

/**
 * Estimated time between going missing and being found, from the two dates.
 * Day-level at best: `exact` is false when either date is truncated.
 */
export function getTimeMissing(incident: Incident): { days: number; exact: boolean } {
  const missing = parsePartialDate(incident.dateMissing);
  const found = parsePartialDate(incident.dateFound);
  return {
    days: Math.max(0, Math.round((found.time - missing.time) / 86_400_000)),
    exact: missing.exact && found.exact,
  };
}

export function formatTimeMissing(incident: Incident): string {
  const { days, exact } = getTimeMissing(incident);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (days < 1) return 'Under a day';
  let text: string;
  if (days < 14) text = plural(days, 'day');
  else if (days < 60) text = plural(Math.round(days / 7), 'week');
  else if (days < 365) text = plural(Math.round(days / 30.44), 'month');
  else {
    const years = days / 365.25;
    text = years < 10 ? `${Number(years.toFixed(1))} years` : plural(Math.round(years), 'year');
  }
  return exact ? text : `About ${text}`;
}

/** Short tags shown with each incident: behavior category, terrain, time missing. */
export function getIncidentTags(incident: Incident): { label: string; value: string }[] {
  return [
    { label: 'Behavior', value: getCategoryLabel(incident.category) },
    { label: 'Terrain', value: getTerrainLabel(incident) },
    { label: 'Time missing', value: formatTimeMissing(incident) },
  ];
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

function validatePoint(point: IncidentPoint | undefined, label: string): string[] {
  if (!point) return [`${label}: missing`];
  const errors: string[] = [];
  if (!Number.isFinite(point.lat) || point.lat < -90 || point.lat > 90) {
    errors.push(`${label}: invalid lat`);
  }
  if (!Number.isFinite(point.lng) || point.lng < -180 || point.lng > 180) {
    errors.push(`${label}: invalid lng`);
  }
  if (!POINT_TYPES.includes(point.type)) errors.push(`${label}: unknown type "${point.type}"`);
  if (!(point.precision in PRECISION_LABELS)) {
    errors.push(`${label}: unknown precision "${point.precision}"`);
  }
  if (!Number.isFinite(point.uncertaintyM) || point.uncertaintyM <= 0) {
    errors.push(`${label}: uncertaintyM must be a positive number`);
  }
  if (!point.description) errors.push(`${label}: missing description`);
  if (!point.derivation) errors.push(`${label}: missing derivation`);
  return errors;
}

/** Returns a list of problems with an incident record; empty when valid. */
export function validateIncident(incident: Incident): string[] {
  const errors: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(incident.id ?? '')) errors.push('id must be kebab-case');
  if (!incident.subject) errors.push('missing subject');
  if (!incident.summary) errors.push('missing summary');
  if (!incident.locationName) errors.push('missing locationName');
  if (!/^[A-Z]{2}$/.test(incident.country ?? '')) errors.push('country must be ISO alpha-2');
  if (!(incident.outcome in OUTCOME_LABELS)) errors.push(`unknown outcome "${incident.outcome}"`);
  if (incident.category !== 'other' && !(incident.category in names.profiles)) {
    errors.push(`unknown category "${incident.category}"`);
  }
  if (!(incident.environment in names.environments)) {
    errors.push(`unknown environment "${incident.environment}"`);
  }
  if (!(incident.terrain in names.terrain)) errors.push(`unknown terrain "${incident.terrain}"`);
  if (!DATE_PATTERN.test(incident.dateMissing ?? '')) errors.push('invalid dateMissing');
  if (!DATE_PATTERN.test(incident.dateFound ?? '')) errors.push('invalid dateFound');
  if (
    DATE_PATTERN.test(incident.dateMissing ?? '') &&
    DATE_PATTERN.test(incident.dateFound ?? '') &&
    incident.dateFound.slice(0, incident.dateMissing.length) <
      incident.dateMissing.slice(0, incident.dateFound.length)
  ) {
    errors.push('dateFound is before dateMissing');
  }
  if (!Number.isInteger(incident.groupSize) || incident.groupSize < 1) {
    errors.push('groupSize must be a positive integer');
  }
  errors.push(...validatePoint(incident.lkp, 'lkp'));
  errors.push(...validatePoint(incident.found, 'found'));
  if (!Array.isArray(incident.sources) || incident.sources.length === 0) {
    errors.push('at least one source is required');
  } else {
    for (const source of incident.sources) {
      if (!source.title || !/^https?:\/\//.test(source.url ?? '')) {
        errors.push(`invalid source "${source.url}"`);
      }
    }
  }
  return errors;
}
