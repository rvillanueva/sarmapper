/** Map state carried by older share links (?ipp=…&dir=…&b=…). */
export interface UrlLngLat {
  lng: number;
  lat: number;
}

export interface UrlState {
  ipp?: UrlLngLat;
  direction?: UrlLngLat;
  behaviorHierarchy?: string[];
}

function parseLngLat(value: string): UrlLngLat | null {
  const parts = value.split(',');
  if (parts.length !== 2) return null;
  const lng = Number.parseFloat(parts[0]);
  const lat = Number.parseFloat(parts[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return { lng, lat };
}

export function readUrlState(): UrlState {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const state: UrlState = {};
  const ippParam = params.get('ipp');
  if (ippParam) {
    const parsed = parseLngLat(ippParam);
    if (parsed) state.ipp = parsed;
  }
  const dirParam = params.get('dir');
  if (dirParam) {
    const parsed = parseLngLat(dirParam);
    if (parsed) state.direction = parsed;
  }
  const bParam = params.get('b');
  if (bParam) {
    const hierarchy = bParam.split(',').map((s) => s.trim()).filter(Boolean);
    if (hierarchy.length > 0) state.behaviorHierarchy = hierarchy;
  }
  return state;
}
