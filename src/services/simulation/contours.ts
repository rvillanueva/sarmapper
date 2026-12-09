import { contours } from 'd3-contour';
import { gaussianBlur } from './hotspots';

/**
 * Vector outlines traced from the simulation grid, so the map can draw
 * smooth containment lines and hotspot boundaries instead of stretched
 * pixels.
 *
 * Coordinates are fractional grid units (column, row), where cell centres
 * sit at .5. This is TerrainGrid's convention, so callers project them with
 * the grid's own transform.
 */

export type Ring = [number, number][];
/** Outer ring first, then holes. */
export type Polygon = Ring[];

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(a / 2);
}

/** Chaikin corner cutting on a closed ring. */
export function chaikin(ring: Ring, iterations = 2): Ring {
  let pts = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1)
    : ring.slice();
  for (let it = 0; it < iterations && pts.length >= 3; it++) {
    const next: Ring = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      next.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
      next.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
    }
    pts = next;
  }
  pts.push(pts[0]);
  return pts;
}

/** Douglas–Peucker simplification of a closed ring (tolerance in grid units). */
export function simplify(ring: Ring, tolerance: number): Ring {
  if (ring.length <= 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;
  // A closed ring starts and ends on the same point, so split it at the
  // vertex farthest from the start and simplify each half.
  let far = 1;
  let farD = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
    if (d > farD) { farD = d; far = i; }
  }
  keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, ring.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = ring[i];
      let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px;
      const ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

function tidy(polygons: Polygon[], minArea: number): Polygon[] {
  const out: Polygon[] = [];
  for (const poly of polygons) {
    if (!poly.length || ringArea(poly[0]) < minArea) continue;
    const rings = [poly[0], ...poly.slice(1).filter(h => ringArea(h) >= minArea)];
    out.push(rings.map(r => simplify(chaikin(r, 2), 0.15)));
  }
  return out;
}

function pointInPolygon(x: number, y: number, poly: Polygon): boolean {
  let inside = false;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < xi + ((y - yi) / (yj - yi)) * (xj - xi)) inside = !inside;
    }
  }
  return inside;
}

/** Share of the density's total mass inside a polygon (cell-centre sampling). */
export function massInside(poly: Polygon, density: Float32Array, width: number, height: number, total: number): number {
  const outer = poly[0];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of outer) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  let mass = 0;
  for (let row = Math.max(0, Math.floor(minY)); row <= Math.min(height - 1, Math.ceil(maxY)); row++) {
    for (let col = Math.max(0, Math.floor(minX)); col <= Math.min(width - 1, Math.ceil(maxX)); col++) {
      if (pointInPolygon(col + 0.5, row + 0.5, poly)) mass += density[row * width + col];
    }
  }
  return total > 0 ? mass / total : 0;
}

export interface TraceLevelOptions {
  /** Drop islands smaller than this many cells. */
  minArea?: number;
  /**
   * Drop islands holding less than this share of the total probability.
   * The sparse tail of a Monte Carlo run otherwise breaks the outer level
   * into dozens of single-subject specks that add clutter but no search
   * value. (The outer line then encloses slightly less than its nominal
   * level.)
   */
  minMass?: number;
}

/**
 * Isobands of a density grid at the given thresholds (descending density
 * = ascending containment). Returns one multipolygon per threshold.
 */
export function traceLevels(
  density: Float32Array,
  width: number,
  height: number,
  thresholds: number[],
  options: TraceLevelOptions = {},
): Polygon[][] {
  const minArea = options.minArea ?? 6;
  const minMass = options.minMass ?? 0;
  const gen = contours().size([width, height]).smooth(true);
  const values = Array.from(density);
  let total = 0;
  for (let i = 0; i < density.length; i++) total += density[i];
  return thresholds.map(t => {
    if (!(t > 0)) return [];
    const [mp] = gen.thresholds([t])(values);
    let polys = mp.coordinates as Polygon[];
    if (minMass > 0) polys = polys.filter(p => p.length && massInside(p, density, width, height, total) >= minMass);
    return tidy(polys, minArea);
  });
}

/**
 * Smooth outlines for each labelled region (e.g. hotspot basins).
 * The binary mask is softened before tracing so boundaries follow curves
 * rather than cell edges.
 */
export function traceLabels(labels: Int32Array, width: number, height: number, count: number): Polygon[][] {
  const gen = contours().size([width, height]).smooth(true).thresholds([0.5]);
  const mask = new Float32Array(width * height);
  const out: Polygon[][] = [];
  for (let l = 0; l < count; l++) {
    for (let i = 0; i < mask.length; i++) mask[i] = labels[i] === l ? 1 : 0;
    const soft = gaussianBlur(mask, width, height, 0.8);
    const [mp] = gen(Array.from(soft));
    out.push(tidy(mp.coordinates as Polygon[], 2));
  }
  return out;
}
