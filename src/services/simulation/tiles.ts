/** Web-Mercator slippy-tile helpers used for fetching DEM and vector tiles. */

export function lngToTileX(lng: number, z: number): number {
  return ((lng + 180) / 360) * 2 ** z;
}

export function latToTileY(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

export function tileXToLng(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}

export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** Ground size of one pixel of a 256-px tile, in metres. */
export function metersPerPixel(lat: number, z: number, tileSize = 256): number {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (tileSize * 2 ** z);
}

export interface TileCoord {
  x: number;
  y: number;
  z: number;
}

export interface LngLatBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function tilesCovering(bounds: LngLatBounds, z: number): TileCoord[] {
  const max = 2 ** z - 1;
  const clamp = (v: number) => Math.min(max, Math.max(0, v));
  const x0 = clamp(Math.floor(lngToTileX(bounds.west, z)));
  const x1 = clamp(Math.floor(lngToTileX(bounds.east, z)));
  const y0 = clamp(Math.floor(latToTileY(bounds.north, z)));
  const y1 = clamp(Math.floor(latToTileY(bounds.south, z)));
  const tiles: TileCoord[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) tiles.push({ x, y, z });
  }
  return tiles;
}

/** Mapbox Terrain-RGB / terrain-dem encoding → metres. */
export function decodeTerrainRGB(r: number, g: number, b: number): number {
  return -10000 + (r * 65536 + g * 256 + b) * 0.1;
}
