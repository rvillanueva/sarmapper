import LngLat from '../services/LngLat';

export interface LatLng {
  lat: number;
  lng: number;
}

const FALLBACK_DIRECTION_DISTANCE_KM = 1;

export function isValidLatLng({ lat, lng }: LatLng): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Normalizes any angle to [0, 360). */
export function normalizeBearing(bearing: number): number {
  return ((bearing % 360) + 360) % 360;
}

export function bearingBetween(from: LatLng, to: LatLng): number {
  return normalizeBearing(new LngLat(from).getBearingTo(to));
}

/**
 * Fills a behavior hierarchy from parsed values, keeping the default for any
 * level the parser left empty.
 */
export function mergeBehaviorKeys(
  current: string[],
  parsed: (string | null | undefined)[],
): string[] {
  return current.map((key, i) => parsed[i] ?? key);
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
