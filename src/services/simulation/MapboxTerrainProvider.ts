import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import TerrainGrid, { Land, type LandClass } from './TerrainGrid';
import TrailNetwork, { RouteKind, clipPolyline, type RouteLine } from './TrailNetwork';
import type { LngLatLike } from './projection';
import {
  decodeTerrainRGB,
  latToTileY,
  lngToTileX,
  metersPerPixel,
  tileXToLng,
  tileYToLat,
  tilesCovering,
  type LngLatBounds,
  type TileCoord,
} from './tiles';

/**
 * Builds a TerrainGrid from Mapbox tiles:
 *  - elevation: `mapbox.terrain-rgb` raster tiles (Terrain-RGB encoding),
 *  - trails / roads / water: `mapbox.mapbox-streets-v8` vector tiles.
 *
 * Works in a Web Worker and on the main thread. It needs `fetch`,
 * `createImageBitmap` and `OffscreenCanvas` (or a custom `decodeImage`).
 * Tiles are cached in memory, so later runs nearby cost nothing.
 */

export interface RasterImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface MapboxTerrainOptions {
  accessToken: string;
  /** Override fetch (tests, proxies). */
  fetch?: typeof fetch;
  /** Override PNG decoding (e.g. for Node). */
  decodeImage?: (blob: Blob) => Promise<RasterImage>;
  /** Cap on elevation tiles, to keep requests bounded. */
  maxTiles?: number;
  /**
   * Cap on street (trail/water) tiles. These must be z14 to include
   * footpaths, so large searches cover only a central area.
   */
  maxVectorTiles?: number;
  onProgress?: (fraction: number, message: string) => void;
}

const ROAD_TRAIL_CLASSES = new Set(['path', 'track', 'pedestrian']);
const ROAD_DRIVABLE_CLASSES = new Set([
  'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link',
  'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'street',
  'street_limited', 'service',
]);
// Waterway *lines* are all treated as passable drainages: in the backcountry
// most mapped "rivers" are wadeable forks and creeks. Rivers too wide to
// cross are mapped as `water` polygons, which are barriers.
const STREAM_WATERWAYS = new Set(['river', 'stream', 'canal', 'drain', 'ditch']);

async function defaultDecodeImage(blob: Blob): Promise<RasterImage> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable for DEM decoding');
  ctx.drawImage(bitmap, 0, 0);
  const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close?.();
  return { width: img.width, height: img.height, data: img.data };
}

export default class MapboxTerrainProvider {
  private opts: Required<Omit<MapboxTerrainOptions, 'onProgress'>> & Pick<MapboxTerrainOptions, 'onProgress'>;
  private demCache = new Map<string, Promise<Float32Array | null>>();
  private vectorCache = new Map<string, Promise<VectorTile | null>>();

  constructor(options: MapboxTerrainOptions) {
    this.opts = {
      ...options,
      fetch: options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args)),
      decodeImage: options.decodeImage ?? defaultDecodeImage,
      maxTiles: options.maxTiles ?? 100,
      maxVectorTiles: options.maxVectorTiles ?? 324,
    };
  }

  /**
   * Build a terrain grid covering `radius` metres around `origin`.
   * Missing tiles are reported in `warnings`, not thrown, so a simulation
   * can still run (flat, or without trails) when data is unavailable.
   */
  async load(origin: LngLatLike, radius: number, onProgress?: MapboxTerrainOptions['onProgress']) {
    const progress = onProgress ?? this.opts.onProgress ?? (() => {});
    const grid = TerrainGrid.around(origin, radius);
    const warnings: string[] = [];
    const bounds = this.boundsOf(grid);

    progress(0, 'Fetching elevation');
    try {
      const ok = await this.loadElevation(grid, bounds, f => progress(f * 0.5, 'Fetching elevation'));
      if (!ok) warnings.push('Elevation data unavailable — simulating on flat terrain.');
    } catch (err) {
      warnings.push(`Elevation failed: ${(err as Error).message}. Simulating on flat terrain.`);
    }

    progress(0.5, 'Fetching trails and water');
    try {
      const ok = await this.loadFeatures(grid, bounds, f => progress(0.5 + f * 0.45, 'Fetching trails and water'), warnings);
      if (!ok) warnings.push('Trail/water data unavailable — trails and barriers ignored.');
    } catch (err) {
      warnings.push(`Trail data failed: ${(err as Error).message}. Trails and barriers ignored.`);
    }

    progress(0.95, 'Analysing terrain');
    if (grid.network) grid.network.setElevation((x, y) => grid.elevationAt(x, y));
    // Never start an agent in water: clear the IPP's own cell.
    const ippIndex = grid.indexAt(0, 0);
    if (ippIndex >= 0 && grid.land[ippIndex] === Land.WATER) grid.land[ippIndex] = Land.OPEN;
    grid.computeDistanceFields();
    progress(1, 'Terrain ready');
    return { grid, warnings };
  }

  private boundsOf(grid: TerrainGrid): LngLatBounds {
    const sw = grid.projection.toLngLat(-grid.halfWidth, -grid.halfHeight);
    const ne = grid.projection.toLngLat(grid.halfWidth, grid.halfHeight);
    return { west: sw.lng, south: sw.lat, east: ne.lng, north: ne.lat };
  }

  /** Pick the coarsest zoom whose tiles still resolve `target` metres, within the tile cap. */
  private chooseZoom(bounds: LngLatBounds, lat: number, target: number, minZ: number, maxZ: number) {
    let z = maxZ;
    while (z > minZ && metersPerPixel(lat, z - 1) <= target) z--;
    while (z > minZ && tilesCovering(bounds, z).length > this.opts.maxTiles) z--;
    return z;
  }

  // --- Elevation ----------------------------------------------------------

  private async loadElevation(grid: TerrainGrid, bounds: LngLatBounds, progress: (f: number) => void) {
    const lat = grid.spec.origin.lat;
    const z = this.chooseZoom(bounds, lat, grid.cellSize, 6, 14);
    const tiles = tilesCovering(bounds, z);
    let done = 0;
    const decoded = await Promise.all(
      tiles.map(async t => {
        const data = await this.fetchDem(t);
        progress(++done / tiles.length);
        return [t, data] as const;
      }),
    );
    const byKey = new Map<string, Float32Array>();
    for (const [t, data] of decoded) if (data) byKey.set(`${t.x}/${t.y}`, data);
    if (byKey.size === 0) return false;

    const size = 256;
    const n = 2 ** z;
    const w = grid.width;
    let missing = 0;
    for (let row = 0; row < grid.height; row++) {
      for (let col = 0; col < w; col++) {
        const [x, y] = grid.cellCenter(col, row);
        const { lng, lat: la } = grid.projection.toLngLat(x, y);
        const tx = ((lng + 180) / 360) * n;
        const r = (la * Math.PI) / 180;
        const ty = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
        const v = sampleDem(byKey, tx, ty, size);
        if (v == null) missing++;
        grid.elevation[row * w + col] = v ?? 0;
      }
    }
    grid.hasElevation = missing < grid.elevation.length;
    return grid.hasElevation;
  }

  private fetchDem(t: TileCoord): Promise<Float32Array | null> {
    const key = `${t.z}/${t.x}/${t.y}`;
    let p = this.demCache.get(key);
    if (!p) {
      p = (async () => {
        const url = `https://api.mapbox.com/v4/mapbox.terrain-rgb/${key}.pngraw?access_token=${this.opts.accessToken}`;
        const res = await this.opts.fetch(url);
        if (!res.ok) return null;
        const img = await this.opts.decodeImage(await res.blob());
        const out = new Float32Array(img.width * img.height);
        for (let i = 0; i < out.length; i++) {
          out[i] = decodeTerrainRGB(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
        }
        return out;
      })().catch(() => null);
      this.demCache.set(key, p);
    }
    return p;
  }

  // --- Trails, roads, water ----------------------------------------------

  private async loadFeatures(
    grid: TerrainGrid,
    bounds: LngLatBounds,
    progress: (f: number) => void,
    warnings: string[],
  ) {
    // Streets v8 drops footpaths below z14 (z13 tiles keep only roads and
    // tracks), so always use z14. If the whole area needs too many tiles,
    // cover a central square around the IPP instead and say so.
    const z = 14;
    let tiles = tilesCovering(bounds, z);
    if (tiles.length > this.opts.maxVectorTiles) {
      const side = Math.floor(Math.sqrt(this.opts.maxVectorTiles));
      const cx = Math.floor(lngToTileX(grid.spec.origin.lng, z));
      const cy = Math.floor(latToTileY(grid.spec.origin.lat, z));
      const half = Math.floor(side / 2);
      tiles = tiles.filter(t => Math.abs(t.x - cx) <= half && Math.abs(t.y - cy) <= half);
      const km = (metersPerPixel(grid.spec.origin.lat, z) * 256 * (half + 0.5)) / 1000;
      warnings.push(`Trails and water mapped within about ${km.toFixed(0)} km of the IPP; ignored beyond that.`);
    }
    let done = 0;
    const loaded = await Promise.all(
      tiles.map(async t => {
        const vt = await this.fetchVector(t);
        progress(++done / tiles.length);
        return [t, vt] as const;
      }),
    );
    const valid = loaded.filter(([, vt]) => vt) as [TileCoord, VectorTile][];
    if (!valid.length) return false;

    const dilate = grid.cellSize < 20 ? 1 : 0;
    // Paint water first so trails and roads crossing it act as bridges.
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'water', t, grid, (rings, type) => {
        if (type === 3) grid.paintPolygon(rings, Land.WATER);
      });
    }
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'waterway', t, grid, (lines, type, props) => {
        if (type !== 2) return;
        const cls = String(props.class ?? '');
        if (!STREAM_WATERWAYS.has(cls)) return;
        for (const line of lines) grid.paintLine(line, Land.STREAM, 0);
      });
    }
    const routes: RouteLine[] = [];
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'road', t, grid, (lines, type, props) => {
        if (type !== 2) return;
        const cls = String(props.class ?? '');
        const landClass: LandClass | null = ROAD_TRAIL_CLASSES.has(cls)
          ? Land.TRAIL
          : ROAD_DRIVABLE_CLASSES.has(cls) ? Land.ROAD : null;
        if (landClass == null) return;
        const kind = landClass === Land.TRAIL ? RouteKind.TRAIL : RouteKind.ROAD;
        const name = typeof props.name === 'string' ? props.name : undefined;
        for (const line of lines) {
          grid.paintLine(line, landClass, dilate);
          routes.push({ points: line, kind, name });
        }
      }, true);
    }
    // The same lines as a graph, for agents that walk the trail network.
    if (routes.length) {
      // Trails end at the edge of the tiles we loaded, not because they stop there.
      const west = Math.min(...tiles.map(t => t.x));
      const east = Math.max(...tiles.map(t => t.x)) + 1;
      const north = Math.min(...tiles.map(t => t.y));
      const south = Math.max(...tiles.map(t => t.y)) + 1;
      const [minX, maxY] = grid.projection.toLocal(tileXToLng(west, z), tileYToLat(north, z));
      const [maxX, minY] = grid.projection.toLocal(tileXToLng(east, z), tileYToLat(south, z));
      grid.routeLines = routes;
      grid.network = TrailNetwork.fromLines(routes, { minX, minY, maxX, maxY });
    }
    return true;
  }

  private fetchVector(t: TileCoord): Promise<VectorTile | null> {
    const key = `${t.z}/${t.x}/${t.y}`;
    let p = this.vectorCache.get(key);
    if (!p) {
      p = (async () => {
        const url = `https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/${key}.vector.pbf?access_token=${this.opts.accessToken}`;
        const res = await this.opts.fetch(url);
        if (!res.ok) return null;
        return new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())));
      })().catch(() => null);
      this.vectorCache.set(key, p);
    }
    return p;
  }
}

/** Bilinear DEM sample at fractional tile coordinates; null if no tile. */
function sampleDem(tiles: Map<string, Float32Array>, tx: number, ty: number, size: number): number | null {
  const px = tx * size - 0.5;
  const py = ty * size - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const get = (gx: number, gy: number): number | null => {
    const tileX = Math.floor(gx / size);
    const tileY = Math.floor(gy / size);
    const data = tiles.get(`${tileX}/${tileY}`);
    if (!data) return null;
    return data[(gy - tileY * size) * size + (gx - tileX * size)];
  };
  const a = get(x0, y0);
  const b = get(x0 + 1, y0) ?? a;
  const c = get(x0, y0 + 1) ?? a;
  const d = get(x0 + 1, y0 + 1) ?? b ?? c;
  if (a == null || b == null || c == null || d == null) return a;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Iterate a vector-tile layer's features as rings/lines in local metres. */
export function forEachGeometry(
  vt: VectorTile,
  layerName: string,
  t: TileCoord,
  grid: TerrainGrid,
  fn: (parts: [number, number][][], type: number, props: Record<string, unknown>) => void,
  /** Clip lines to the tile's own extent, so neighbouring tiles' pieces meet end to end. */
  clipLines = false,
) {
  const layer = vt.layers[layerName];
  if (!layer) return;
  const extent = layer.extent;
  const toLocal = ([px, py]: [number, number]) => {
    const lng = tileXToLng(t.x + px / extent, t.z);
    const lat = tileYToLat(t.y + py / extent, t.z);
    return grid.projection.toLocal(lng, lat);
  };
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    let rings = f.loadGeometry().map(ring => ring.map(p => [p.x, p.y] as [number, number]));
    if (clipLines && f.type === 2) rings = rings.flatMap(line => clipPolyline(line, 0, 0, extent, extent));
    fn(rings.map(ring => ring.map(toLocal)), f.type, f.properties);
  }
}
