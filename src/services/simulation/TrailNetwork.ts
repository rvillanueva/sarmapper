/**
 * Trail and road network as a graph, in local metres around the IPP.
 *
 * The raster grid knows which cells are trail, but not how trails connect.
 * Lost hikers mostly start on a trail and get lost where the route asks for
 * a decision: at junctions, at summits, where a trail fades out. Modelling
 * that needs the network itself, so this class keeps the trail and road
 * lines from the vector tiles as nodes and edges.
 *
 *  - Every vertex is a node. Vertices closer than SNAP_M merge, which joins
 *    pieces of one line split across tile boundaries and joins trails that
 *    share a vertex at a junction.
 *  - Nodes with three or more edges are junctions; nodes with one are dead
 *    ends (where a mapped trail stops, or the edge of the loaded area).
 *  - Edges are grouped into segments: runs between junctions and dead ends,
 *    split so no segment is longer than MAX_SEGMENT_M. Segments are the
 *    units a search planner assigns to a hasty team.
 */

export const RouteKind = {
  TRAIL: 1,
  ROAD: 2,
} as const;
export type RouteKindValue = (typeof RouteKind)[keyof typeof RouteKind];

export interface RouteLine {
  points: [number, number][];
  kind: RouteKindValue;
  name?: string;
}

export interface NetworkSegment {
  /** Node indices in order along the segment. */
  nodes: number[];
  lengthM: number;
  kind: RouteKindValue;
  name: string | null;
}

/** Vertices closer than this are the same node (metres). */
const SNAP_M = 3;
/**
 * A trail end this close to another trail joins it. Tiles don't always
 * share a vertex where one trail meets another mid-segment, which would
 * otherwise leave a false dead end beside the junction.
 */
const JOIN_M = 12;
/** Dead ends this close to the edge of the loaded area are where the data stops, not the trail. */
const COVERAGE_MARGIN_M = 150;
/** Longest segment reported for search assignments (metres). */
const MAX_SEGMENT_M = 1500;
/** Spatial index bucket size (metres). */
const BUCKET_M = 100;

export interface Coverage {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NearestEdge {
  edge: number;
  /** Position along the edge from its `a` node, 0..1. */
  t: number;
  x: number;
  y: number;
  distance: number;
}

export default class TrailNetwork {
  readonly nodeX: number[] = [];
  readonly nodeY: number[] = [];
  /** Elevation of each node in metres (0 until `setElevation`). */
  nodeZ: Float32Array = new Float32Array(0);
  /** Edge endpoints, kind, length and the segment each edge belongs to. */
  readonly edgeA: number[] = [];
  readonly edgeB: number[] = [];
  readonly edgeKind: RouteKindValue[] = [];
  readonly edgeLength: number[] = [];
  readonly edgeName: (string | null)[] = [];
  edgeSegment: Int32Array = new Int32Array(0);
  /** Edges incident to each node. */
  readonly adjacency: number[][] = [];
  /** Nodes that stand on a local high point (summit, saddle top, knoll). */
  highPoint: Uint8Array = new Uint8Array(0);
  segments: NetworkSegment[] = [];
  /** Area the lines were loaded for, if known. */
  coverage: Coverage | null = null;

  private nodeIndex = new Map<string, number[]>();
  private edgeKeys = new Set<string>();
  private buckets = new Map<string, number[]>();
  private finished = false;

  static fromLines(lines: RouteLine[], coverage: Coverage | null = null): TrailNetwork {
    const net = new TrailNetwork();
    net.coverage = coverage;
    for (const line of lines) net.addLine(line);
    net.finish();
    return net;
  }

  get nodeCount() {
    return this.nodeX.length;
  }
  get edgeCount() {
    return this.edgeA.length;
  }

  degree(node: number) {
    return this.adjacency[node]?.length ?? 0;
  }

  isJunction(node: number) {
    return this.degree(node) >= 3;
  }

  isDeadEnd(node: number) {
    return this.degree(node) <= 1;
  }

  /** Whether a node lies at the edge of the area the lines were loaded for. */
  atCoverageEdge(node: number) {
    const c = this.coverage;
    if (!c) return false;
    const x = this.nodeX[node];
    const y = this.nodeY[node];
    return (
      x - c.minX < COVERAGE_MARGIN_M || c.maxX - x < COVERAGE_MARGIN_M ||
      y - c.minY < COVERAGE_MARGIN_M || c.maxY - y < COVERAGE_MARGIN_M
    );
  }

  other(edge: number, node: number) {
    return this.edgeA[edge] === node ? this.edgeB[edge] : this.edgeA[edge];
  }

  addLine(line: RouteLine) {
    if (this.finished) throw new Error('TrailNetwork is finished');
    let prev = -1;
    for (const [x, y] of line.points) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const node = this.nodeAt(x, y);
      if (prev >= 0 && prev !== node) this.addEdge(prev, node, line.kind, line.name ?? null);
      prev = node;
    }
  }

  private nodeAt(x: number, y: number): number {
    const kx = Math.round(x / SNAP_M);
    const ky = Math.round(y / SNAP_M);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.nodeIndex.get(`${kx + dx},${ky + dy}`);
        if (!list) continue;
        for (const n of list) {
          if (Math.hypot(this.nodeX[n] - x, this.nodeY[n] - y) <= SNAP_M) return n;
        }
      }
    }
    const n = this.nodeX.length;
    this.nodeX.push(x);
    this.nodeY.push(y);
    this.adjacency.push([]);
    const key = `${kx},${ky}`;
    const list = this.nodeIndex.get(key);
    if (list) list.push(n);
    else this.nodeIndex.set(key, [n]);
    return n;
  }

  /** Add an edge; returns its index, or -1 if it already exists. */
  private addEdge(a: number, b: number, kind: RouteKindValue, name: string | null): number {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (this.edgeKeys.has(key)) return -1;
    this.edgeKeys.add(key);
    const e = this.edgeA.length;
    this.edgeA.push(a);
    this.edgeB.push(b);
    this.edgeKind.push(kind);
    this.edgeLength.push(Math.hypot(this.nodeX[b] - this.nodeX[a], this.nodeY[b] - this.nodeY[a]));
    this.edgeName.push(name || null);
    this.adjacency[a].push(e);
    this.adjacency[b].push(e);
    return e;
  }

  /** Index edges, build segments. Call once after adding every line. */
  finish() {
    if (this.finished) return;
    this.finished = true;
    for (let e = 0; e < this.edgeCount; e++) this.indexEdge(e);
    this.joinDeadEnds();
    this.nodeIndex.clear();
    this.edgeKeys.clear();
    this.nodeZ = new Float32Array(this.nodeCount);
    this.highPoint = new Uint8Array(this.nodeCount);
    this.buildSegments();
  }

  /** Connect trail ends that stop just short of, or on, another trail. */
  private joinDeadEnds() {
    const count = this.nodeCount;
    for (let n = 0; n < count; n++) {
      if (this.degree(n) !== 1) continue;
      const own = this.adjacency[n][0];
      const x = this.nodeX[n];
      const y = this.nodeY[n];
      const hit = this.nearest(x, y, JOIN_M, undefined, e => this.edgeA[e] === n || this.edgeB[e] === n || e === own);
      if (!hit) continue;
      const a = this.edgeA[hit.edge];
      const b = this.edgeB[hit.edge];
      const ta = hit.t * this.edgeLength[hit.edge];
      const tb = (1 - hit.t) * this.edgeLength[hit.edge];
      let target: number;
      if (ta <= SNAP_M) target = a;
      else if (tb <= SNAP_M) target = b;
      else target = this.splitEdge(hit.edge, hit.x, hit.y);
      if (target === n || target === this.other(own, n)) continue;
      const added = this.addEdge(n, target, this.edgeKind[own], this.edgeName[own]);
      if (added >= 0) this.indexEdge(added);
    }
  }

  /** Split an edge at x/y, returning the new node. */
  private splitEdge(edge: number, x: number, y: number): number {
    const m = this.nodeX.length;
    this.nodeX.push(x);
    this.nodeY.push(y);
    this.adjacency.push([]);
    const b = this.edgeB[edge];
    // edge now runs a → m; a new edge carries m → b.
    this.edgeB[edge] = m;
    this.edgeLength[edge] = Math.hypot(x - this.nodeX[this.edgeA[edge]], y - this.nodeY[this.edgeA[edge]]);
    this.adjacency[b] = this.adjacency[b].filter(e => e !== edge);
    this.adjacency[m].push(edge);
    const added = this.addEdge(m, b, this.edgeKind[edge], this.edgeName[edge]);
    if (added >= 0) this.indexEdge(added);
    return m;
  }

  private indexEdge(e: number) {
    const a = this.edgeA[e];
    const b = this.edgeB[e];
    const x0 = Math.floor(Math.min(this.nodeX[a], this.nodeX[b]) / BUCKET_M);
    const x1 = Math.floor(Math.max(this.nodeX[a], this.nodeX[b]) / BUCKET_M);
    const y0 = Math.floor(Math.min(this.nodeY[a], this.nodeY[b]) / BUCKET_M);
    const y1 = Math.floor(Math.max(this.nodeY[a], this.nodeY[b]) / BUCKET_M);
    for (let bx = x0; bx <= x1; bx++) {
      for (let by = y0; by <= y1; by++) {
        const key = `${bx},${by}`;
        const list = this.buckets.get(key);
        if (list) list.push(e);
        else this.buckets.set(key, [e]);
      }
    }
  }

  /** Split the network into runs between junctions and dead ends. */
  private buildSegments() {
    const seg = new Int32Array(this.edgeCount).fill(-1);
    const segments: NetworkSegment[] = [];
    const walk = (start: number, firstEdge: number) => {
      let nodes = [start];
      let length = 0;
      let trailLen = 0;
      let name: string | null = null;
      let id = segments.length;
      const close = () => {
        if (nodes.length < 2) return;
        segments.push({
          nodes,
          lengthM: length,
          kind: trailLen >= length / 2 ? RouteKind.TRAIL : RouteKind.ROAD,
          name,
        });
      };
      let node = start;
      let edge = firstEdge;
      for (;;) {
        seg[edge] = id;
        const next = this.other(edge, node);
        nodes.push(next);
        length += this.edgeLength[edge];
        if (this.edgeKind[edge] === RouteKind.TRAIL) trailLen += this.edgeLength[edge];
        name ??= this.edgeName[edge];
        node = next;
        if (this.degree(node) !== 2) break;
        const following = this.adjacency[node][0] === edge ? this.adjacency[node][1] : this.adjacency[node][0];
        if (seg[following] >= 0) break; // closed loop
        if (length >= MAX_SEGMENT_M) {
          close();
          id = segments.length;
          nodes = [node];
          length = 0;
          trailLen = 0;
          name = null;
        }
        edge = following;
      }
      close();
    };
    for (let n = 0; n < this.nodeCount; n++) {
      if (this.degree(n) === 2) continue;
      for (const e of this.adjacency[n]) if (seg[e] < 0) walk(n, e);
    }
    // Whatever is left are loops with no junction on them.
    for (let e = 0; e < this.edgeCount; e++) if (seg[e] < 0) walk(this.edgeA[e], e);
    this.edgeSegment = seg;
    this.segments = segments;
  }

  /**
   * Sample node elevations and mark high points: summits and knolls, where
   * the node is the top of the ground within ~120 m, no ground ~400 m away
   * is more than a little higher, and it stands well above that ground on
   * average. Points along a rising ridge fail the second test.
   */
  setElevation(elevationAt: (x: number, y: number) => number) {
    const z = this.nodeZ;
    for (let n = 0; n < this.nodeCount; n++) z[n] = elevationAt(this.nodeX[n], this.nodeY[n]);
    const dirs = 8;
    for (let n = 0; n < this.nodeCount; n++) {
      const x = this.nodeX[n];
      const y = this.nodeY[n];
      let nearMax = -Infinity;
      let farMax = -Infinity;
      let farSum = 0;
      for (let k = 0; k < dirs; k++) {
        const a = (k * 2 * Math.PI) / dirs;
        nearMax = Math.max(nearMax, elevationAt(x + Math.sin(a) * 120, y + Math.cos(a) * 120));
        const far = elevationAt(x + Math.sin(a) * 400, y + Math.cos(a) * 400);
        farMax = Math.max(farMax, far);
        farSum += far;
      }
      this.highPoint[n] = z[n] >= nearMax - 3 && z[n] >= farMax - 10 && z[n] - farSum / dirs > 40 ? 1 : 0;
    }
  }

  /**
   * Nearest point on the network to x/y within `maxDistance`, optionally
   * only on edges of one kind.
   */
  nearest(
    x: number,
    y: number,
    maxDistance: number,
    kind?: RouteKindValue,
    exclude?: (edge: number) => boolean,
  ): NearestEdge | null {
    let best: NearestEdge | null = null;
    const r = Math.ceil(maxDistance / BUCKET_M);
    const bx = Math.floor(x / BUCKET_M);
    const by = Math.floor(y / BUCKET_M);
    const seen = new Set<number>();
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        const list = this.buckets.get(`${bx + dx},${by + dy}`);
        if (!list) continue;
        for (const e of list) {
          if (seen.has(e)) continue;
          seen.add(e);
          if (kind != null && this.edgeKind[e] !== kind) continue;
          if (exclude?.(e)) continue;
          const ax = this.nodeX[this.edgeA[e]];
          const ay = this.nodeY[this.edgeA[e]];
          const vx = this.nodeX[this.edgeB[e]] - ax;
          const vy = this.nodeY[this.edgeB[e]] - ay;
          const len2 = vx * vx + vy * vy;
          const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2)) : 0;
          const px = ax + vx * t;
          const py = ay + vy * t;
          const d = Math.hypot(x - px, y - py);
          if (d <= maxDistance && (!best || d < best.distance)) best = { edge: e, t, x: px, y: py, distance: d };
        }
      }
    }
    return best;
  }

  /**
   * Follow the route from `node` along `edge` the way a walker sees it: on
   * through plain bends (degree-2 nodes) until the next junction or dead
   * end, or until `maxM` metres. Returns where that look ends, how far it
   * is along the route, and the last edge taken.
   */
  lookahead(node: number, edge: number, maxM: number): { node: number; edge: number; lengthM: number } {
    let length = 0;
    let at = node;
    let e = edge;
    for (;;) {
      length += this.edgeLength[e];
      at = this.other(e, at);
      if (length >= maxM || this.degree(at) !== 2) break;
      const adj = this.adjacency[at];
      const next = adj[0] === e ? adj[1] : adj[0];
      if (next === edge) break; // closed loop
      e = next;
    }
    return { node: at, edge: e, lengthM: length };
  }

  /**
   * Shortest route lengths (metres) from a point on an edge to every node
   * within `maxM` along the network (Dijkstra). `via[n]` is the edge a walker
   * takes into node n on that route, or -1 for nodes out of reach and for the
   * start edge's own ends. Nodes out of reach have distance Infinity.
   */
  shortestPaths(start: NearestEdge, maxM: number): { distance: Float64Array; via: Int32Array } {
    const n = this.nodeCount;
    const distance = new Float64Array(n).fill(Infinity);
    const via = new Int32Array(n).fill(-1);
    const heap = new MinHeap();
    const len = this.edgeLength[start.edge];
    const a = this.edgeA[start.edge];
    const b = this.edgeB[start.edge];
    distance[a] = start.t * len;
    distance[b] = (1 - start.t) * len;
    heap.push(a, distance[a]);
    heap.push(b, distance[b]);
    while (heap.size) {
      const [node, d] = heap.pop();
      if (d > distance[node]) continue;
      for (const e of this.adjacency[node]) {
        const other = this.other(e, node);
        const nd = d + this.edgeLength[e];
        if (nd < distance[other] && nd <= maxM) {
          distance[other] = nd;
          via[other] = e;
          heap.push(other, nd);
        }
      }
    }
    return { distance, via };
  }

  /** Polyline of a segment in local metres. */
  segmentPoints(s: number): [number, number][] {
    return this.segments[s].nodes.map(n => [this.nodeX[n], this.nodeY[n]]);
  }
}

/**
 * Clip a polyline to an axis-aligned box, returning the pieces inside.
 * Vector tiles carry a buffer beyond their edge; clipping each tile to its
 * own extent makes pieces from neighbouring tiles meet end to end instead
 * of overlapping.
 */
export function clipPolyline(
  points: [number, number][],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number][][] {
  const out: [number, number][][] = [];
  let current: [number, number][] = [];
  const push = (p: [number, number]) => {
    const last = current[current.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) current.push(p);
  };
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    // Liang–Barsky.
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    let inside = true;
    for (const [p, q] of [
      [-dx, x0 - minX],
      [dx, maxX - x0],
      [-dy, y0 - minY],
      [dy, maxY - y0],
    ] as const) {
      if (p === 0) {
        if (q < 0) { inside = false; break; }
        continue;
      }
      const r = q / p;
      if (p < 0) { if (r > t1) { inside = false; break; } if (r > t0) t0 = r; }
      else { if (r < t0) { inside = false; break; } if (r < t1) t1 = r; }
    }
    if (!inside) {
      if (current.length > 1) out.push(current);
      current = [];
      continue;
    }
    if (t0 > 0 && current.length > 1) {
      out.push(current);
      current = [];
    } else if (t0 > 0) {
      current = [];
    }
    push([x0 + dx * t0, y0 + dy * t0]);
    push([x0 + dx * t1, y0 + dy * t1]);
    if (t1 < 1) {
      if (current.length > 1) out.push(current);
      current = [];
    }
  }
  if (current.length > 1) out.push(current);
  return out;
}

/** Binary min-heap of (node, key) pairs for Dijkstra. */
class MinHeap {
  private nodes: number[] = [];
  private keys: number[] = [];

  get size() {
    return this.nodes.length;
  }

  push(node: number, key: number) {
    const nodes = this.nodes;
    const keys = this.keys;
    let i = nodes.length;
    nodes.push(node);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      nodes[i] = nodes[parent];
      keys[i] = keys[parent];
      i = parent;
    }
    nodes[i] = node;
    keys[i] = key;
  }

  pop(): [number, number] {
    const nodes = this.nodes;
    const keys = this.keys;
    const top: [number, number] = [nodes[0], keys[0]];
    const lastNode = nodes.pop()!;
    const lastKey = keys.pop()!;
    const n = nodes.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastKey) break;
        nodes[i] = nodes[c];
        keys[i] = keys[c];
        i = c;
      }
      nodes[i] = lastNode;
      keys[i] = lastKey;
    }
    return top;
  }
}
