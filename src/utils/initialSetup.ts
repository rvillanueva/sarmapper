import LngLat from '../services/LngLat';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Laid out as a 3x3 compass rose, row by row; the center cell is "unknown". */
export const COMPASS_DIRECTIONS: { label: string; name: string; bearing: number | null }[] = [
  { label: 'NW', name: 'Northwest', bearing: 315 },
  { label: 'N', name: 'North', bearing: 0 },
  { label: 'NE', name: 'Northeast', bearing: 45 },
  { label: 'W', name: 'West', bearing: 270 },
  { label: 'Unknown', name: 'Unknown', bearing: null },
  { label: 'E', name: 'East', bearing: 90 },
  { label: 'SW', name: 'Southwest', bearing: 225 },
  { label: 'S', name: 'South', bearing: 180 },
  { label: 'SE', name: 'Southeast', bearing: 135 },
];

const FALLBACK_DIRECTION_DISTANCE_KM = 1;

/** Parses "lat, lng" (comma and/or whitespace separated). Returns null if invalid. */
export function parseLatLng(input: string): LatLng | null {
  const parts = input.trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function formatLatLng({ lat, lng }: LatLng): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

/**
 * Places the direction-of-travel marker along `bearing` from the last known
 * point, at the subject's median (50%) travel distance so the arrow sits on
 * the corresponding range ring.
 */
export function getDirectionPoint(
  origin: LatLng,
  bearing: number,
  distancesKm: number[] | undefined,
): LatLng {
  const median = distancesKm?.[1];
  const km = median && median > 0 ? median : FALLBACK_DIRECTION_DISTANCE_KM;
  return new LngLat(origin).moveTo(bearing, km * 1000).toJSON();
}

/** Normalizes any angle to [0, 360). */
export function normalizeBearing(bearing: number): number {
  return ((bearing % 360) + 360) % 360;
}

/**
 * Fills a behavior hierarchy from parsed values, keeping the current choice
 * for any level the parser left empty.
 */
export function mergeBehaviorKeys(
  current: string[],
  parsed: (string | null | undefined)[],
): string[] {
  return current.map((key, i) => parsed[i] ?? key);
}
