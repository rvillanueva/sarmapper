/**
 * Builds a TerrainGrid from open data, for benchmark snapshots that can be
 * stored and shared:
 *
 *  - elevation: USGS 3D Elevation Program (3DEP), public domain, from the
 *    National Map's 3DEPElevation ImageServer (United States only);
 *  - trails, roads, streams, water: OpenStreetMap, © OpenStreetMap
 *    contributors, ODbL, read as z14 vector tiles from a Protomaps daily
 *    planet build (build.protomaps.com) with HTTP range requests.
 *
 * Protomaps tiles were chosen over the Overpass API: Overpass is meant for
 * small queries, and public instances time out or refuse queries covering
 * 60 km squares of roads. The tiles carry the same OSM features, with sea
 * polygons already built, and are read the way MapboxTerrainProvider reads
 * Mapbox Streets, with the same classification (Mapbox Streets is itself
 * built mostly from OSM). Unlike the Mapbox provider this maps trails over
 * the whole grid, not only the central 16–20 km.
 *
 * Node only (benchmarks). Tiles are cached on disk in tools/benchmark/.cache/
 * (per build), so re-taking a snapshot doesn't fetch them again. Daily
 * builds are kept for a few weeks; the build used is recorded in the
 * manifest, and the snapshot itself is the durable copy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { fromArrayBuffer } from 'geotiff';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { forEachGeometry } from '../../src/services/simulation/MapboxTerrainProvider';
import TerrainGrid, { Land, type LandClass } from '../../src/services/simulation/TerrainGrid';
import TrailNetwork, { RouteKind, type RouteLine } from '../../src/services/simulation/TrailNetwork';
import type { LngLatLike } from '../../src/services/simulation/projection';
import { tileXToLng, tileYToLat, tilesCovering, type TileCoord } from '../../src/services/simulation/tiles';

const DEM_URL = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const BUILDS_URL = 'https://build-metadata.protomaps.dev/builds.json';
const BUILD_BASE = 'https://build.protomaps.com/';
const CACHE_DIR = path.resolve(__dirname, '.cache');
/** Footpaths and trail names need z14, as with Mapbox Streets. */
const ZOOM = 14;
const CONCURRENCY = 12;

// Protomaps basemap `roads` kinds: `path` holds footways, paths, tracks,
// steps, bridleways, cycleways (Mapbox's path/track/pedestrian classes);
// highways and major/minor roads are drivable (Mapbox street/service and up).
const ROAD_KINDS = new Set(['highway', 'major_road', 'minor_road']);
// As in MapboxTerrainProvider: waterway lines are passable drainages;
// water areas (lakes, wide rivers, sea) are barriers. One difference:
// Mapbox puts intermittent streams in a class of their own, which the app
// ignores, while Protomaps tiles don't mark them, so here desert washes
// count as drainages.
const STREAM_KINDS = new Set(['river', 'stream', 'canal', 'drain', 'ditch']);

export interface OpenDataOptions {
  /** Protomaps build, e.g. `20261210`. Default: the newest. */
  build?: string;
  fetch?: typeof fetch;
  log?: (message: string) => void;
}

export default class OpenDataTerrainProvider {
  readonly name = 'open';
  readonly description =
    'USGS 3DEP elevation (public domain); OpenStreetMap trails, roads and water (© OpenStreetMap contributors, ODbL) from a Protomaps z14 planet build; via OpenDataTerrainProvider';
  /** The Protomaps build used, once resolved. */
  build: string | null;
  private fetchFn: typeof fetch;
  private log: (message: string) => void;
  private archive: Promise<PMTiles> | null = null;

  constructor(options: OpenDataOptions = {}) {
    this.build = options.build ?? process.env.PROTOMAPS_BUILD ?? null;
    this.fetchFn = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
    this.log = options.log ?? (() => {});
  }

  /**
   * Build a terrain grid covering `radius` metres around `origin`. With
   * `probe`, skip elevation (enough to check for water and nearby trails).
   */
  async load(origin: LngLatLike, radius: number, probe = false) {
    const grid = TerrainGrid.around(origin, radius);
    const warnings: string[] = [];
    const sw = grid.projection.toLngLat(-grid.halfWidth, -grid.halfHeight);
    const ne = grid.projection.toLngLat(grid.halfWidth, grid.halfHeight);
    const bounds = { west: sw.lng, south: sw.lat, east: ne.lng, north: ne.lat };

    if (!probe) {
      try {
        if (!(await this.loadElevation(grid, bounds))) warnings.push('Elevation data unavailable — flat terrain.');
      } catch (err) {
        warnings.push(`Elevation failed: ${(err as Error).message}. Flat terrain.`);
      }
    }
    // Feature failures throw: a snapshot without trails or water is no use.
    await this.loadFeatures(grid, bounds, warnings);

    if (grid.network) grid.network.setElevation((x, y) => grid.elevationAt(x, y));
    const ippIndex = grid.indexAt(0, 0);
    if (ippIndex >= 0 && grid.land[ippIndex] === Land.WATER) grid.land[ippIndex] = Land.OPEN;
    grid.computeDistanceFields();
    return { grid, warnings };
  }

  // --- Elevation ----------------------------------------------------------

  private async loadElevation(grid: TerrainGrid, b: { west: number; south: number; east: number; north: number }) {
    // Request at half the grid's cell size and sample bilinearly.
    const cosLat = Math.cos((grid.spec.origin.lat * Math.PI) / 180);
    const pad = (grid.cellSize * 2) / 111320;
    const west = b.west - pad / cosLat;
    const east = b.east + pad / cosLat;
    const south = b.south - pad;
    const north = b.north + pad;
    const res = grid.cellSize / 2;
    const width = Math.min(4000, Math.ceil(((east - west) * 111320 * cosLat) / res));
    const height = Math.min(4000, Math.ceil(((north - south) * 111320) / res));
    const params = new URLSearchParams({
      bbox: [west, south, east, north].join(','),
      bboxSR: '4326',
      imageSR: '4326',
      size: `${width},${height}`,
      format: 'tiff',
      pixelType: 'F32',
      interpolation: 'RSP_BilinearInterpolation',
      f: 'image',
    });
    const tiff = await fromArrayBuffer(await this.fetchWithRetry(`${DEM_URL}?${params}`));
    const image = await tiff.getImage();
    const [raster] = (await image.readRasters()) as unknown as Float32Array[];
    const w = image.getWidth();
    const h = image.getHeight();
    // The server may widen the box to keep pixels square: use what it returned.
    const [bx0, by0, bx1, by1] = image.getBoundingBox();
    const sx = (bx1 - bx0) / w;
    const sy = (by1 - by0) / h;
    const valid = (v: number) => Number.isFinite(v) && v > -500 && v < 9000;

    let missing = 0;
    for (let row = 0; row < grid.height; row++) {
      for (let col = 0; col < grid.width; col++) {
        const [x, y] = grid.cellCenter(col, row);
        const p = grid.projection.toLngLat(x, y);
        const px = (p.lng - bx0) / sx - 0.5;
        const py = (by1 - p.lat) / sy - 0.5;
        const x0 = Math.max(0, Math.min(w - 2, Math.floor(px)));
        const y0 = Math.max(0, Math.min(h - 2, Math.floor(py)));
        const fx = Math.max(0, Math.min(1, px - x0));
        const fy = Math.max(0, Math.min(1, py - y0));
        const a = raster[y0 * w + x0];
        const c = raster[y0 * w + x0 + 1];
        const d = raster[(y0 + 1) * w + x0];
        const e = raster[(y0 + 1) * w + x0 + 1];
        let v: number | null = null;
        if (valid(a) && valid(c) && valid(d) && valid(e)) {
          v = (a * (1 - fx) + c * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
        } else if (valid(a)) v = a;
        if (v == null) missing++;
        grid.elevation[row * grid.width + col] = v ?? 0;
      }
    }
    if (missing) this.log(`Elevation: ${missing} cells without data`);
    grid.hasElevation = missing < grid.elevation.length / 2;
    return grid.hasElevation;
  }

  // --- OpenStreetMap (Protomaps tiles) ------------------------------------

  private getArchive() {
    this.archive ??= (async () => {
      if (!this.build) {
        const builds = (await (await this.fetchFn(BUILDS_URL)).json()) as { key: string }[];
        this.build = builds[builds.length - 1].key.replace(/\.pmtiles$/, '');
      }
      this.log(`Protomaps build ${this.build}`);
      return new PMTiles(`${BUILD_BASE}${this.build}.pmtiles`);
    })();
    return this.archive;
  }

  private async fetchTile(t: TileCoord): Promise<VectorTile | null> {
    const archive = await this.getArchive();
    const file = path.join(CACHE_DIR, `protomaps-${this.build}`, `${t.z}-${t.x}-${t.y}.mvt`);
    let bytes: Uint8Array | null = null;
    if (fs.existsSync(file)) {
      bytes = new Uint8Array(fs.readFileSync(file));
    } else {
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await archive.getZxy(t.z, t.x, t.y);
          bytes = res ? new Uint8Array(res.data) : new Uint8Array(0);
          break;
        } catch (err) {
          if (attempt >= 4) throw err;
          await sleep(2000 * 2 ** attempt);
        }
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    // An empty tile (open sea, or nothing mapped) is valid.
    return bytes.length ? new VectorTile(new PbfReader(bytes)) : null;
  }

  private async loadFeatures(grid: TerrainGrid, bounds: { west: number; south: number; east: number; north: number }, warnings: string[]) {
    const tiles = tilesCovering(bounds, ZOOM);
    const loaded: [TileCoord, VectorTile | null][] = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < tiles.length) {
          const t = tiles[next++];
          loaded.push([t, await this.fetchTile(t)]);
        }
      }),
    );
    const valid = loaded.filter(([, vt]) => vt) as [TileCoord, VectorTile][];
    this.log(`OSM: ${valid.length} of ${tiles.length} z${ZOOM} tiles have data`);
    if (!valid.length) warnings.push('No OpenStreetMap features found — trails and barriers ignored.');

    const dilate = grid.cellSize < 20 ? 1 : 0;
    // Water areas first, so trails and roads crossing them act as bridges.
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'water', t, grid, (rings, type) => {
        if (type === 3) grid.paintPolygon(rings, Land.WATER);
      });
    }
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'water', t, grid, (lines, type, props) => {
        if (type === 2 && STREAM_KINDS.has(String(props.kind ?? ''))) for (const line of lines) grid.paintLine(line, Land.STREAM, 0);
      });
    }
    const routes: RouteLine[] = [];
    for (const [t, vt] of valid) {
      forEachGeometry(vt, 'roads', t, grid, (lines, type, props) => {
        if (type !== 2) return;
        const kind = String(props.kind ?? '');
        const road = ROAD_KINDS.has(kind) || props.kind_detail === 'living_street';
        const landClass: LandClass | null = kind === 'path' ? Land.TRAIL : road ? Land.ROAD : null;
        if (landClass == null) return;
        const name = typeof props.name === 'string' && props.name ? props.name : undefined;
        for (const line of lines) {
          if (line.length < 2) continue;
          grid.paintLine(line, landClass, dilate);
          routes.push({ points: line, kind: landClass === Land.TRAIL ? RouteKind.TRAIL : RouteKind.ROAD, name });
        }
      }, true);
    }
    if (routes.length) {
      // Trails end at the edge of the tiles loaded, not because they stop there.
      const west = Math.min(...tiles.map(t => t.x));
      const east = Math.max(...tiles.map(t => t.x)) + 1;
      const north = Math.min(...tiles.map(t => t.y));
      const south = Math.max(...tiles.map(t => t.y)) + 1;
      const [minX, maxY] = grid.projection.toLocal(tileXToLng(west, ZOOM), tileYToLat(north, ZOOM));
      const [maxX, minY] = grid.projection.toLocal(tileXToLng(east, ZOOM), tileYToLat(south, ZOOM));
      grid.routeLines = routes;
      grid.network = TrailNetwork.fromLines(routes, { minX, minY, maxX, maxY });
    }
  }

  private async fetchWithRetry(url: string): Promise<ArrayBuffer> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await this.fetchFn(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.arrayBuffer();
      } catch (err) {
        lastError = err;
        await sleep(3000 * 2 ** attempt);
      }
    }
    throw lastError;
  }
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
