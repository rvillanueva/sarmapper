/**
 * Suggested search assignments: foot routes along the trail network that a
 * hasty team can walk in one operational period, chosen to sweep the trail
 * segments where the most simulated subjects ended.
 *
 * Each route starts where a team can get onto the network: the point
 * nearest the IPP, or anywhere on a road (teams are driven to trailheads).
 * It walks the shortest way to a high-scoring segment, then carries on
 * along connected segments while they still hold simulated subjects and the
 * route stays within its length budget. Routes are chosen greedily: the
 * route that sweeps the largest share of the remaining subjects goes first,
 * the trail it covers is struck off, and the next route is chosen from what
 * is left.
 *
 * Roads are left to vehicle patrols: they're access, not assignments.
 */
import TrailNetwork, { RouteKind } from './TrailNetwork';

export interface AssignmentOptions {
  /** Most routes to suggest. */
  maxAssignments?: number;
  /** Longest route one way, approach included (metres). */
  maxLengthM?: number;
  /** Routes sweeping less than this share of simulated subjects aren't suggested. */
  minProbability?: number;
  /** Let routes start anywhere on a road, not just near the IPP. */
  fromRoads?: boolean;
}

export interface PlannedAssignment {
  /** Polyline in local metres, from where the team sets off. */
  points: [number, number][];
  /** Walked length, one way (metres). */
  lengthM: number;
  /** Total ascent along the route, one way (metres). */
  climbM: number;
  /** Share of simulated subjects who ended on or beside the trail it sweeps. */
  probability: number;
  /** Network segments the route walks, in order. */
  segments: number[];
  /** Segments this route is the first to sweep (others only walk them to get there). */
  swept: number[];
  /** Where the team sets off: near the IPP, or from a road. */
  start: 'ipp' | 'road';
  /** The route finishes on a road, so the team can be collected there. */
  endsAtRoad: boolean;
}

export const DEFAULT_ASSIGNMENT_OPTIONS: Required<AssignmentOptions> = {
  maxAssignments: 6,
  maxLengthM: 5000,
  minProbability: 0.01,
  fromRoads: true,
};

/** Hasty-search pace on trail (km/h), before time for climbing. */
export const HASTY_PACE_KMH = 3;
/** Extra time for ascent, Naismith-style (metres of climb per hour). */
const CLIMB_M_PER_HOUR = 600;
/** Off-trail distance from the IPP to the network beyond which we draw the link. */
const DRAW_LINK_M = 15;
/** Candidate segments to try as the first searched segment of each route. */
const MAX_SEEDS = 40;

/**
 * Estimated hours for a team to walk an assignment: out and back, or one
 * way when it finishes on a road.
 */
export function assignmentHours(a: Pick<PlannedAssignment, 'lengthM' | 'climbM' | 'endsAtRoad'>): number {
  const km = (a.lengthM / 1000) * (a.endsAtRoad ? 1 : 2);
  return km / HASTY_PACE_KMH + a.climbM / CLIMB_M_PER_HOUR;
}

interface Route {
  nodes: number[];
  segments: number[];
  covered: Set<number>;
  lengthM: number;
  probability: number;
  start: 'ipp' | 'road';
}

/**
 * Plan search assignments over a trail network.
 *
 * `segmentDensity` is the share of simulated subjects ending on or beside
 * each network segment. Coordinates are local metres with the IPP at 0,0.
 */
export function planAssignments(
  net: TrailNetwork,
  segmentDensity: ArrayLike<number>,
  options: AssignmentOptions = {},
): PlannedAssignment[] {
  const opts = { ...DEFAULT_ASSIGNMENT_OPTIONS, ...options };
  const segs = net.segments;
  if (!segs.length || !net.nodeCount) return [];

  // What is left to find on each segment. Roads are vehicle work.
  const value = new Float64Array(segs.length);
  for (let s = 0; s < segs.length; s++) {
    if (segs[s].kind === RouteKind.TRAIL) value[s] = segmentDensity[s] ?? 0;
  }

  const roadNode = new Uint8Array(net.nodeCount);
  for (let e = 0; e < net.edgeCount; e++) {
    if (net.edgeKind[e] === RouteKind.ROAD) {
      roadNode[net.edgeA[e]] = 1;
      roadNode[net.edgeB[e]] = 1;
    }
  }

  // Where a team on foot joins the network from the IPP.
  let ippNode = 0;
  let ippOffset = Infinity;
  for (let n = 0; n < net.nodeCount; n++) {
    const d = Math.hypot(net.nodeX[n], net.nodeY[n]);
    if (d < ippOffset) {
      ippOffset = d;
      ippNode = n;
    }
  }

  const { dist, pred, fromRoad } = shortestPaths(net, ippNode, ippOffset, opts.fromRoads ? roadNode : null);

  /** Where segment `s` goes when entered at `node`, or null if `node` isn't one of its ends. */
  const walkFrom = (s: number, node: number): number[] | null => {
    const nodes = segs[s].nodes;
    if (nodes[0] === node) return nodes;
    if (nodes[nodes.length - 1] === node) return nodes.slice().reverse();
    return null;
  };

  /** Trail segments that can be walked next from `node`. */
  const nextSegments = (node: number, covered: Set<number>): number[] => {
    const out: number[] = [];
    for (const e of net.adjacency[node]) {
      const s = net.edgeSegment[e];
      if (s < 0 || covered.has(s) || out.includes(s)) continue;
      if (segs[s].kind !== RouteKind.TRAIL || !walkFrom(s, node)) continue;
      out.push(s);
    }
    return out;
  };

  const gain = (s: number, covered: Set<number>) => (covered.has(s) ? 0 : value[s]);

  /** Best value reachable from `node` within `budget` metres, looking `depth` segments ahead. */
  const lookahead = (node: number, covered: Set<number>, budget: number, depth: number): number => {
    if (depth <= 0) return 0;
    let best = 0;
    for (const s of nextSegments(node, covered)) {
      if (segs[s].lengthM > budget) continue;
      const nodes = walkFrom(s, node)!;
      covered.add(s);
      const v = value[s] + lookahead(nodes[nodes.length - 1], covered, budget - segs[s].lengthM, depth - 1);
      covered.delete(s);
      best = Math.max(best, v);
    }
    return best;
  };

  const append = (route: Route, nodes: number[], s: number) => {
    route.probability += gain(s, route.covered);
    route.covered.add(s);
    route.segments.push(s);
    route.lengthM += segs[s].lengthM;
    route.nodes.push(...nodes.slice(1));
  };

  /** The route that starts by sweeping segment `seed`, or null if it can't be reached in budget. */
  const buildRoute = (seed: number): Route | null => {
    const nodes = segs[seed].nodes;
    const a = nodes[0];
    const b = nodes[nodes.length - 1];
    const entry = dist[a] <= dist[b] ? a : b;
    if (!Number.isFinite(dist[entry]) || dist[entry] + segs[seed].lengthM > opts.maxLengthM) return null;

    // Approach: walk back from the entry to where the team set off.
    const approach = [entry];
    const approachSegments: number[] = [];
    for (let n = entry; pred[n] >= 0; ) {
      const e = pred[n];
      const s = net.edgeSegment[e];
      if (s >= 0 && approachSegments[approachSegments.length - 1] !== s) approachSegments.push(s);
      n = net.other(e, n);
      approach.push(n);
    }
    approach.reverse();
    approachSegments.reverse();
    const route: Route = {
      nodes: approach,
      segments: [],
      covered: new Set(),
      lengthM: dist[entry],
      probability: 0,
      start: fromRoad[entry] ? 'road' : 'ipp',
    };
    // The approach sweeps the trail it follows too.
    for (const s of approachSegments) {
      route.probability += gain(s, route.covered);
      route.covered.add(s);
      route.segments.push(s);
    }
    append(route, walkFrom(seed, entry)!, seed);

    // Carry on along connected trail while it still holds simulated subjects.
    const minStep = opts.minProbability / 4;
    for (;;) {
      const node = route.nodes[route.nodes.length - 1];
      const budget = opts.maxLengthM - route.lengthM;
      let best = -1;
      let bestScore = 0;
      for (const s of nextSegments(node, route.covered)) {
        if (segs[s].lengthM > budget) continue;
        const end = walkFrom(s, node)!;
        route.covered.add(s);
        const score = value[s] + lookahead(end[end.length - 1], route.covered, budget - segs[s].lengthM, 2);
        route.covered.delete(s);
        if (score > bestScore) {
          bestScore = score;
          best = s;
        }
      }
      if (best < 0 || bestScore < minStep) break;
      append(route, walkFrom(best, node)!, best);
    }
    // Don't end on connectors that found nothing.
    while (route.segments.length > 1) {
      const last = route.segments[route.segments.length - 1];
      if (value[last] >= minStep || last === seed) break;
      route.segments.pop();
      route.covered.delete(last);
      route.probability -= value[last];
      route.lengthM -= segs[last].lengthM;
      route.nodes.length -= segs[last].nodes.length - 1;
    }
    return route;
  };

  const planned: PlannedAssignment[] = [];
  while (planned.length < opts.maxAssignments) {
    const seeds = Array.from(value.keys())
      .filter(s => value[s] >= opts.minProbability / 4)
      .sort((x, y) => value[y] - value[x])
      .slice(0, MAX_SEEDS);
    let best: Route | null = null;
    for (const seed of seeds) {
      const route = buildRoute(seed);
      if (!route) continue;
      if (
        !best ||
        route.probability > best.probability + 1e-9 ||
        (Math.abs(route.probability - best.probability) <= 1e-9 && route.lengthM < best.lengthM)
      ) {
        best = route;
      }
    }
    if (!best || best.probability < opts.minProbability) break;
    const swept = best.segments.filter(s => value[s] > 0);
    for (const s of best.covered) value[s] = 0;

    const points: [number, number][] = best.nodes.map(n => [net.nodeX[n], net.nodeY[n]]);
    const first = best.nodes[0];
    if (best.start === 'ipp' && first === ippNode && ippOffset > DRAW_LINK_M) points.unshift([0, 0]);
    let climbM = 0;
    for (let i = 1; i < best.nodes.length; i++) {
      climbM += Math.max(0, net.nodeZ[best.nodes[i]] - net.nodeZ[best.nodes[i - 1]]);
    }
    const last = best.nodes[best.nodes.length - 1];
    planned.push({
      points,
      lengthM: best.lengthM,
      climbM,
      probability: best.probability,
      segments: best.segments,
      swept,
      start: best.start,
      endsAtRoad: opts.fromRoads && roadNode[last] === 1 && best.nodes.length > 1,
    });
  }
  return planned;
}

/**
 * Walking distance from the nearest place a team can set off: the IPP
 * (joining the network at `ippNode`, `ippOffset` metres away) or any road
 * node. `pred` holds the edge each node was reached by (-1 at a start).
 */
function shortestPaths(net: TrailNetwork, ippNode: number, ippOffset: number, roadNode: Uint8Array | null) {
  const n = net.nodeCount;
  const dist = new Float64Array(n).fill(Infinity);
  const pred = new Int32Array(n).fill(-1);
  const fromRoad = new Uint8Array(n);
  const heap = new MinHeap();
  if (roadNode) {
    for (let i = 0; i < n; i++) {
      if (!roadNode[i]) continue;
      dist[i] = 0;
      fromRoad[i] = 1;
      heap.push(i, 0);
    }
  }
  if (ippOffset < dist[ippNode]) {
    dist[ippNode] = ippOffset;
    fromRoad[ippNode] = 0;
    heap.push(ippNode, ippOffset);
  }
  while (heap.size) {
    const [node, d] = heap.pop();
    if (d > dist[node]) continue;
    for (const e of net.adjacency[node]) {
      const next = net.other(e, node);
      const nd = d + net.edgeLength[e];
      if (nd < dist[next]) {
        dist[next] = nd;
        pred[next] = e;
        fromRoad[next] = fromRoad[node];
        heap.push(next, nd);
      }
    }
  }
  return { dist, pred, fromRoad };
}

class MinHeap {
  private items: number[] = [];
  private keys: number[] = [];

  get size() {
    return this.items.length;
  }

  push(item: number, key: number) {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): [number, number] {
    const top: [number, number] = [this.items[0], this.keys[0]];
    const lastItem = this.items.pop()!;
    const lastKey = this.keys.pop()!;
    if (this.items.length) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.keys.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }
}
