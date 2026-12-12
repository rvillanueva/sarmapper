import type TrailNetwork from './TrailNetwork';
import type { RouteLine } from './TrailNetwork';
import LocalProjection, { type LngLatLike } from './projection';

/** Land classes rasterised into the grid. Order matters only for display. */
export const Land = {
  OPEN: 0,
  /** Footpaths, tracks, bridleways — attractive, fast to travel. */
  TRAIL: 1,
  /** Drivable roads. */
  ROAD: 2,
  /** Streams / drainages: passable, but they channel movement. */
  STREAM: 3,
  /** Lakes, rivers, sea: treated as impassable barriers. */
  WATER: 4,
} as const;
export type LandClass = (typeof Land)[keyof typeof Land];

export interface GridSpec {
  /** Centre of the grid (normally the IPP). */
  origin: LngLatLike;
  /** Cell edge length in metres. */
  cellSize: number;
  width: number;
  height: number;
}

/** Distances beyond this are not tracked by the distance fields (metres). */
const MAX_FIELD_DISTANCE = 5000;

/**
 * A square metric raster centred on the IPP holding everything the movement
 * model needs to know about the ground: elevation, land class, and distance
 * fields to trails, roads and drainages (used to "sense" nearby features).
 *
 * Row 0 is the northern edge; column 0 is the western edge.
 */
export default class TerrainGrid {
  readonly spec: GridSpec;
  readonly projection: LocalProjection;
  readonly elevation: Float32Array;
  readonly land: Uint8Array;
  trailDistance: Float32Array;
  roadDistance: Float32Array;
  streamDistance: Float32Array;
  /** Whether any real elevation data was loaded (false => flat). */
  hasElevation = false;
  /**
   * Trail and road lines as a graph, when they were loaded. The raster
   * classes above are still painted from the same lines.
   */
  network: TrailNetwork | null = null;
  /** The trail and road lines the network was built from (kept for snapshots). */
  routeLines: RouteLine[] | null = null;

  constructor(spec: GridSpec) {
    this.spec = spec;
    this.projection = new LocalProjection(spec.origin);
    const n = spec.width * spec.height;
    this.elevation = new Float32Array(n);
    this.land = new Uint8Array(n);
    this.trailDistance = new Float32Array(n).fill(MAX_FIELD_DISTANCE);
    this.roadDistance = new Float32Array(n).fill(MAX_FIELD_DISTANCE);
    this.streamDistance = new Float32Array(n).fill(MAX_FIELD_DISTANCE);
  }

  /** Build an empty grid that comfortably contains `radius` metres. */
  static around(origin: LngLatLike, radius: number, maxCells = 480, minCellSize = 15): TerrainGrid {
    const span = radius * 2;
    const cellSize = Math.max(minCellSize, span / maxCells);
    const size = Math.max(16, Math.ceil(span / cellSize));
    return new TerrainGrid({ origin, cellSize, width: size, height: size });
  }

  get width() {
    return this.spec.width;
  }
  get height() {
    return this.spec.height;
  }
  get cellSize() {
    return this.spec.cellSize;
  }
  get halfWidth() {
    return (this.spec.width * this.spec.cellSize) / 2;
  }
  get halfHeight() {
    return (this.spec.height * this.spec.cellSize) / 2;
  }

  /** Continuous column/row (cell centres at .5) for a local x/y. */
  toGrid(x: number, y: number): [number, number] {
    return [(x + this.halfWidth) / this.cellSize, (this.halfHeight - y) / this.cellSize];
  }

  /** Local x/y of the centre of a cell. */
  cellCenter(col: number, row: number): [number, number] {
    return [
      (col + 0.5) * this.cellSize - this.halfWidth,
      this.halfHeight - (row + 0.5) * this.cellSize,
    ];
  }

  /** Index of the cell containing local x/y, or -1 if outside. */
  indexAt(x: number, y: number): number {
    const [gx, gy] = this.toGrid(x, y);
    const col = Math.floor(gx);
    const row = Math.floor(gy);
    if (col < 0 || row < 0 || col >= this.spec.width || row >= this.spec.height) return -1;
    return row * this.spec.width + col;
  }

  contains(x: number, y: number): boolean {
    return this.indexAt(x, y) >= 0;
  }

  /** Bilinear elevation at local x/y (clamped at edges). */
  elevationAt(x: number, y: number): number {
    const [gx, gy] = this.toGrid(x, y);
    const w = this.spec.width;
    const h = this.spec.height;
    const fx = Math.min(w - 1, Math.max(0, gx - 0.5));
    const fy = Math.min(h - 1, Math.max(0, gy - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const e = this.elevation;
    const top = e[y0 * w + x0] * (1 - tx) + e[y0 * w + x1] * tx;
    const bottom = e[y1 * w + x0] * (1 - tx) + e[y1 * w + x1] * tx;
    return top * (1 - ty) + bottom * ty;
  }

  landAt(x: number, y: number): number {
    const i = this.indexAt(x, y);
    return i < 0 ? -1 : this.land[i];
  }

  /**
   * Value and downhill-gradient direction of a distance field at x/y.
   * Returns [distance, gx, gy] where (gx, gy) is a unit vector pointing
   * toward the nearest feature (or zeros if none is sensed).
   */
  sampleField(field: Float32Array, x: number, y: number): [number, number, number] {
    const [gxf, gyf] = this.toGrid(x, y);
    const col = Math.floor(gxf);
    const row = Math.floor(gyf);
    const w = this.spec.width;
    const h = this.spec.height;
    if (col < 0 || row < 0 || col >= w || row >= h) return [MAX_FIELD_DISTANCE, 0, 0];
    const d = field[row * w + col];
    const l = field[row * w + Math.max(0, col - 1)];
    const r = field[row * w + Math.min(w - 1, col + 1)];
    const u = field[Math.max(0, row - 1) * w + col];
    const dn = field[Math.min(h - 1, row + 1) * w + col];
    // Toward decreasing distance: east is +x, north is -row.
    const vx = l - r;
    const vy = dn - u;
    const len = Math.hypot(vx, vy);
    if (len < 1e-6) return [d, 0, 0];
    return [d, vx / len, vy / len];
  }

  /** Recompute distance fields after land classes have been painted. */
  computeDistanceFields() {
    const L = this.land;
    this.trailDistance = this.distanceTransform(i => L[i] === Land.TRAIL);
    this.roadDistance = this.distanceTransform(i => L[i] === Land.ROAD);
    this.streamDistance = this.distanceTransform(i => L[i] === Land.STREAM || L[i] === Land.WATER);
  }

  /** Two-pass 8-neighbour chamfer distance transform, in metres. */
  private distanceTransform(isFeature: (i: number) => boolean): Float32Array {
    const w = this.spec.width;
    const h = this.spec.height;
    const a = this.spec.cellSize;
    const b = a * Math.SQRT2;
    const d = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = isFeature(i) ? 0 : MAX_FIELD_DISTANCE;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        let v = d[i];
        if (x > 0) v = Math.min(v, d[i - 1] + a);
        if (y > 0) {
          v = Math.min(v, d[i - w] + a);
          if (x > 0) v = Math.min(v, d[i - w - 1] + b);
          if (x < w - 1) v = Math.min(v, d[i - w + 1] + b);
        }
        d[i] = v;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        let v = d[i];
        if (x < w - 1) v = Math.min(v, d[i + 1] + a);
        if (y < h - 1) {
          v = Math.min(v, d[i + w] + a);
          if (x < w - 1) v = Math.min(v, d[i + w + 1] + b);
          if (x > 0) v = Math.min(v, d[i + w - 1] + b);
        }
        d[i] = Math.min(v, MAX_FIELD_DISTANCE);
      }
    }
    return d;
  }

  // --- Painting helpers (used by terrain providers and tests) -------------

  /** Paint a polyline given in local metres. `widthCells` dilates the line. */
  paintLine(points: [number, number][], landClass: LandClass, widthCells = 0) {
    const step = this.cellSize / 2;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.ceil(len / step));
      for (let s = 0; s <= n; s++) {
        const t = s / n;
        this.paintPoint(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, landClass, widthCells);
      }
    }
  }

  private paintPoint(x: number, y: number, landClass: LandClass, widthCells: number) {
    const [gx, gy] = this.toGrid(x, y);
    const c = Math.floor(gx);
    const r = Math.floor(gy);
    for (let dy = -widthCells; dy <= widthCells; dy++) {
      for (let dx = -widthCells; dx <= widthCells; dx++) {
        const col = c + dx;
        const row = r + dy;
        if (col < 0 || row < 0 || col >= this.spec.width || row >= this.spec.height) continue;
        const i = row * this.spec.width + col;
        // Water is a barrier and wins over anything; otherwise keep the
        // first linear feature painted unless we're upgrading OPEN.
        if (landClass === Land.WATER || this.land[i] === Land.OPEN) this.land[i] = landClass;
        else if (landClass === Land.TRAIL || landClass === Land.ROAD) {
          // A trail/road crossing a stream or river acts as a bridge/ford.
          if (this.land[i] === Land.STREAM || this.land[i] === Land.WATER) this.land[i] = landClass;
        }
      }
    }
  }

  /** Even-odd scanline fill of a polygon (rings in local metres). */
  paintPolygon(rings: [number, number][][], landClass: LandClass) {
    const w = this.spec.width;
    const h = this.spec.height;
    const gridRings = rings.map(ring => ring.map(([x, y]) => this.toGrid(x, y)));
    let minRow = Infinity;
    let maxRow = -Infinity;
    for (const ring of gridRings) {
      for (const [, gy] of ring) {
        minRow = Math.min(minRow, gy);
        maxRow = Math.max(maxRow, gy);
      }
    }
    const r0 = Math.max(0, Math.floor(minRow));
    const r1 = Math.min(h - 1, Math.ceil(maxRow));
    const xs: number[] = [];
    for (let row = r0; row <= r1; row++) {
      const cy = row + 0.5;
      xs.length = 0;
      for (const ring of gridRings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i];
          const [xj, yj] = ring[j];
          if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) / (yj - yi)) * (xj - xi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k] - 0.5));
        const c1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let col = c0; col <= c1; col++) {
          const i = row * w + col;
          // Don't drown bridges: keep trails/roads already painted.
          if (landClass === Land.WATER && (this.land[i] === Land.TRAIL || this.land[i] === Land.ROAD)) continue;
          this.land[i] = landClass;
        }
      }
    }
  }

  /** Fill elevation from a function of local x/y (handy for tests). */
  fillElevation(fn: (x: number, y: number) => number) {
    const w = this.spec.width;
    for (let row = 0; row < this.spec.height; row++) {
      for (let col = 0; col < w; col++) {
        const [x, y] = this.cellCenter(col, row);
        this.elevation[row * w + col] = fn(x, y);
      }
    }
    this.hasElevation = true;
  }
}
