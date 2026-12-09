import config from '../config/env';

/**
 * Server-side place search. Queries two sources in parallel because each
 * covers gaps in the other:
 *
 * - Mapbox Search Box: reliable and fast; finds many landmarks (Half Dome)
 *   but often returns only the road for viewpoints and misses campgrounds.
 * - OpenStreetMap Nominatim: strong on natural and backcountry features
 *   (viewpoints, trailheads, campgrounds), weaker on some landmarks.
 *
 * Mapbox uses MAPBOX_ACCESS_TOKEN if set, else the app's public token.
 *
 * The public Nominatim instance allows at most one request per second and
 * requires an identifying User-Agent:
 * https://operations.osmfoundation.org/policies/nominatim/
 * For production, point NOMINATIM_URL at a self-hosted or commercial
 * Nominatim-compatible API (e.g. https://us1.locationiq.com/v1) and set
 * NOMINATIM_API_KEY if it needs one; it is sent as the `key` parameter.
 */

const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'SARMapper/0.1 (+https://github.com/rvillanueva/sarmapper)';
const MIN_REQUEST_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 8000;
// 429 and Nominatim's 629 mean "slow down"; 503 is a transient overload.
const RETRYABLE_STATUSES = new Set([429, 503, 629]);
const RETRY_DELAYS_MS = [1500, 3000];

export interface GeocodeCandidate {
  source: 'mapbox' | 'openstreetmap';
  name: string;
  description: string;
  kind: string;
  lat: number;
  lng: number;
}

interface NominatimResult {
  name?: string;
  display_name?: string;
  category?: string;
  class?: string;
  type?: string;
  lat?: string;
  lon?: string;
}

// Serialize requests from this server instance to respect the rate limit.
let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

export function nominatimToCandidates(results: NominatimResult[]): GeocodeCandidate[] {
  return results.flatMap((r) => {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [
      {
        source: 'openstreetmap' as const,
        name: r.name || r.display_name?.split(',')[0] || '',
        description: r.display_name ?? '',
        kind: [r.category ?? r.class, r.type].filter(Boolean).join('/'),
        lat,
        lng,
      },
    ];
  });
}

async function searchNominatim(query: string, limit: number): Promise<GeocodeCandidate[]> {
  const base = process.env.NOMINATIM_URL || DEFAULT_NOMINATIM_URL;
  const params = new URLSearchParams({ q: query, format: 'json', limit: String(limit) });
  if (process.env.NOMINATIM_API_KEY) params.set('key', process.env.NOMINATIM_API_KEY);
  const request = () =>
    throttled(() =>
      fetch(`${base}/search?${params}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
    );

  let res = await request();
  for (const delay of RETRY_DELAYS_MS) {
    if (!RETRYABLE_STATUSES.has(res.status)) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    res = await request();
  }
  // LocationIQ answers 404 for "no results" rather than an empty list.
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Geocoder responded ${res.status}`);
  return nominatimToCandidates((await res.json()) as NominatimResult[]);
}

interface MapboxFeature {
  geometry?: { coordinates?: number[] };
  properties?: {
    name?: string;
    full_address?: string;
    place_formatted?: string;
    feature_type?: string;
    poi_category?: string[];
  };
}

export function mapboxToCandidates(features: MapboxFeature[]): GeocodeCandidate[] {
  return features.flatMap((f) => {
    const [lng, lat] = f.geometry?.coordinates ?? [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const p = f.properties ?? {};
    return [
      {
        source: 'mapbox' as const,
        name: p.name ?? '',
        description: p.full_address || p.place_formatted || p.name || '',
        kind: [p.feature_type, ...(p.poi_category ?? [])].filter(Boolean).join('/'),
        lat,
        lng,
      },
    ];
  });
}

async function searchMapbox(query: string, limit: number): Promise<GeocodeCandidate[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
    access_token: process.env.MAPBOX_ACCESS_TOKEN || config.mapboxPublicKey,
  });
  const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Mapbox responded ${res.status}`);
  const json = (await res.json()) as { features?: MapboxFeature[] };
  return mapboxToCandidates(json.features ?? []);
}

/**
 * Searches both sources and returns their candidates together. Throws only
 * if every source fails.
 */
export async function searchPlaces(query: string, limit = 5): Promise<GeocodeCandidate[]> {
  const results = await Promise.allSettled([
    searchMapbox(query, limit),
    searchNominatim(query, limit),
  ]);
  const candidates: GeocodeCandidate[] = [];
  const errors: unknown[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') candidates.push(...r.value);
    else errors.push(r.reason);
  }
  if (errors.length === results.length) {
    throw new AggregateError(errors, 'All place search sources failed');
  }
  return candidates;
}
