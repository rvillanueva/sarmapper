/**
 * Local tangent-plane projection centred on the IPP. x = metres east,
 * y = metres north. Accurate to well under 1% across the ~50 km extents a
 * lost-person search covers, and far cheaper than geodesic math per step.
 */
const EARTH_RADIUS = 6371008.8;
const DEG = Math.PI / 180;

export interface LngLatLike {
  lng: number;
  lat: number;
}

export default class LocalProjection {
  readonly origin: LngLatLike;
  private readonly cosLat: number;

  constructor(origin: LngLatLike) {
    this.origin = { lng: origin.lng, lat: origin.lat };
    this.cosLat = Math.cos(origin.lat * DEG);
  }

  toLocal(lng: number, lat: number): [number, number] {
    const x = (lng - this.origin.lng) * DEG * EARTH_RADIUS * this.cosLat;
    const y = (lat - this.origin.lat) * DEG * EARTH_RADIUS;
    return [x, y];
  }

  toLngLat(x: number, y: number): LngLatLike {
    return {
      lng: this.origin.lng + x / (EARTH_RADIUS * this.cosLat) / DEG,
      lat: this.origin.lat + y / EARTH_RADIUS / DEG,
    };
  }
}
