/**
 * Suggested search assignments: foot routes along the trail network that a
 * hasty team can walk in one operational period.
 *
 * They're planned in two tiers. Close in, every trail is worth a look
 * whatever the simulation says, so the first routes flood all the trail
 * within a chosen distance ring of the IPP (the 50% ring by default),
 * longest uncovered stretches first. Beyond that ring, routes go to the
 * hotspots: the trail segments where the most simulated subjects ended.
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
  /** Most hotspot routes to suggest (beyond any flood routes). */
  maxAssignments?: number;
  /** Longest route one way, approach included (metres). */
  maxLengthM?: number;
  /** Routes sweeping less than this share of simulated subjects aren't suggested. */
  minProbability?: number;
  /** Let routes start anywhere on a road, not just near the IPP. */
  fromRoads?: boolean;
  /** Assign all trail within this distance of the IPP first (metres); null to skip. */
  floodRadiusM?: number | null;
  /** Most routes to spend on flooding the inner ring. */
  maxFloodAssignments?: number;
}

export type AssignmentKind = 'flood' | 'hotspot';

export interface PlannedAssignment {
  /** Flooding the trail inside the ring, or a hotspot beyond it. */
  kind: AssignmentKind;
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

export interface AssignmentPlan {
  /** Flood routes first, then hotspot routes, each in the order chosen. */
  assignments: PlannedAssignment[];
  /** How much of the trail inside the flood ring the flood routes cover. */
  flood: { radiusM: number; trailM: number; assignedM: number } | null;
}

export const DEFAULT_ASSIGNMENT_OPTIONS: Required<AssignmentOptions> = {
  maxAssignments: 6,
  maxLengthM: 5000,
  minProbability: 0.01,
  fromRoads: true,
  floodRadiusM: null,
  maxFloodAssignments: 10,
};

/** Flood routes adding less new trail than this aren't suggested (km). */
const MIN_FLOOD_KM = 0.3;
/**
 * Inside the flood ring every trail is assigned, but when the routes run
 * out first, trail with simulated subjects on it goes first: each 1% of
 * subjects counts like a kilometre of trail.
 */
const FLOOD_DENSITY_KM = 100;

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
  /** Sum of the current tier's value over the segments it sweeps first. */
  score: number;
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
): AssignmentPlan {
  const opts = { ...DEFAULT_ASSIGNMENT_OPTIONS, ...options };
  const segs = net.segments;
  if (!segs.length || !net.nodeCount) return { assignments: [], flood: null };

  // Simulated subjects on each trail segment. Roads are vehicle work.
  const density = new Float64Array(segs.length);
  for (let s = 0; s < segs.length; s++) {
    if (segs[s].kind === RouteKind.TRAIL) density[s] = segmentDensity[s] ?? 0;
  }
  /** Segments some route already sweeps. */
  const assigned = new Uint8Array(segs.length);
  /** What is left to gain on each segment in the tier being planned. */
  let value = new Float64Array(segs.length);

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
    route.score += gain(s, route.covered);
    route.covered.add(s);
    route.segments.push(s);
    route.lengthM += segs[s].lengthM;
    route.nodes.push(...nodes.slice(1));
  };

  /** The route that starts by sweeping segment `seed`, or null if it can't be reached in budget. */
  const buildRoute = (seed: number, minStep: number): Route | null => {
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
      score: 0,
      start: fromRoad[entry] ? 'road' : 'ipp',
    };
    // The approach sweeps the trail it follows too.
    for (const s of approachSegments) {
      route.score += gain(s, route.covered);
      route.covered.add(s);
      route.segments.push(s);
    }
    append(route, walkFrom(seed, entry)!, seed);

    // Carry on along connected trail while it is still worth searching.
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
      route.score -= value[last];
      route.lengthM -= segs[last].lengthM;
      route.nodes.length -= segs[last].nodes.length - 1;
    }
    return route;
  };

  const planned: PlannedAssignment[] = [];
  /** Plan routes greedily on the current `value` until they stop paying. */
  const planTier = (kind: AssignmentKind, maxCount: number, minScore: number, minStep: number) => {
    for (let count = 0; count < maxCount; count++) {
      const seeds = Array.from(value.keys())
        .filter(s => value[s] >= minStep)
        .sort((x, y) => value[y] - value[x])
        .slice(0, MAX_SEEDS);
      let best: Route | null = null;
      for (const seed of seeds) {
        const route = buildRoute(seed, minStep);
        if (!route) continue;
        if (
          !best ||
          route.score > best.score + 1e-9 ||
          (Math.abs(route.score - best.score) <= 1e-9 && route.lengthM < best.lengthM)
        ) {
          best = route;
        }
      }
      if (!best || best.score < minScore) break;
      const swept = best.segments.filter(s => value[s] > 0);
      for (const s of best.covered) {
        value[s] = 0;
        assigned[s] = 1;
      }

      const points: [number, number][] = best.nodes.map(n => [net.nodeX[n], net.nodeY[n]]);
      const first = best.nodes[0];
      if (best.start === 'ipp' && first === ippNode && ippOffset > DRAW_LINK_M) points.unshift([0, 0]);
      let climbM = 0;
      for (let i = 1; i < best.nodes.length; i++) {
        climbM += Math.max(0, net.nodeZ[best.nodes[i]] - net.nodeZ[best.nodes[i - 1]]);
      }
      const last = best.nodes[best.nodes.length - 1];
      planned.push({
        kind,
        points,
        lengthM: best.lengthM,
        climbM,
        probability: swept.reduce((sum, s) => sum + density[s], 0),
        segments: best.segments,
        swept,
        start: best.start,
        endsAtRoad: opts.fromRoads && roadNode[last] === 1 && best.nodes.length > 1,
      });
    }
  };

  // Tier 1: every trail inside the flood ring, valued by its length (km)
  // plus the simulated subjects on it.
  let flood: AssignmentPlan['flood'] = null;
  if (opts.floodRadiusM != null && opts.floodRadiusM > 0) {
    const inside = new Uint8Array(segs.length);
    let trailM = 0;
    for (let s = 0; s < segs.length; s++) {
      if (segs[s].kind !== RouteKind.TRAIL) continue;
      const mid = segs[s].nodes[Math.floor(segs[s].nodes.length / 2)];
      if (Math.hypot(net.nodeX[mid], net.nodeY[mid]) > opts.floodRadiusM) continue;
      inside[s] = 1;
      value[s] = segs[s].lengthM / 1000 + FLOOD_DENSITY_KM * density[s];
      trailM += segs[s].lengthM;
    }
    // Stop once a route would add little trail and few subjects.
    planTier('flood', opts.maxFloodAssignments, MIN_FLOOD_KM, 0.02);
    let assignedM = 0;
    for (let s = 0; s < segs.length; s++) if (inside[s] && assigned[s]) assignedM += segs[s].lengthM;
    flood = { radiusM: opts.floodRadiusM, trailM, assignedM };
  }

  // Tier 2: hotspots, by simulated subjects on trail nobody is sweeping yet.
  value = new Float64Array(segs.length);
  for (let s = 0; s < segs.length; s++) if (!assigned[s]) value[s] = density[s];
  planTier('hotspot', opts.maxAssignments, opts.minProbability, opts.minProbability / 4);

  return { assignments: planned, flood };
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
