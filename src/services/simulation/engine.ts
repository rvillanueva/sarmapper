import Random from './random';
import TerrainGrid, { Land } from './TerrainGrid';
import { RouteKind } from './TrailNetwork';
import {
  STRATEGIES,
  type MovementProfile,
  type StrategyId,
  type StrategyMix,
  type StrategyWeights,
} from './strategies';

/**
 * Monte Carlo lost-person movement engine.
 *
 * Each agent:
 *  1. draws a target straight-line distance from the LPB distance quantiles
 *     for the chosen behavior profile,
 *  2. draws an intended heading from the LPB dispersion quantiles, scaled
 *     by DISPERSION_SCALE, around the direction of travel (uniform when no
 *     direction is set),
 *  3. draws a movement strategy (route, direction, downhill, and so on) from
 *     the profile's strategy mix.
 *
 * Then it moves in up to two phases:
 *
 *  - **On the route network** (when `walkTrails` is set). When the IPP is on or near a trail or road,
 *    most agents (the profile's `trail.start` share) start on it and walk
 *    the network graph. How they find their way depends on the strategy's
 *    `navigation`. Route travelers pick a destination on the network ahead
 *    of them and follow the shortest route there, taking a wrong branch at
 *    a junction now and then (`trail.wrongTurn`); view enhancers do the
 *    same toward a nearby summit. Everyone else, and anyone who has gone
 *    astray, decides at each junction by what they see down each branch
 *    (its direction and climb over the next few hundred metres), preferring
 *    their intended heading and trail they haven't walked yet. They keep
 *    going along the trail between junctions and turn back at dead ends.
 *    Along the way they may leave the network: at a steady rate
 *    per km walked, and with extra chances at junctions, at high points
 *    (summits, where hikers often descend the wrong side) and where a
 *    mapped trail ends. An agent that never leaves ends on the trail, which
 *    is where subjects stopped by injury, heat or cold are found.
 *  - **Off the network.** Agents that left the network, and those that
 *    never started on it, take fixed-length steps. At each step they pick a
 *    heading by sampling candidate directions weighted by persistence,
 *    intent, slope effort (Tobler's hiking function), up/downhill
 *    preference, and attraction to trails, roads and drainages they sense
 *    nearby. Agents that left a trail switch to the profile's off-trail
 *    strategy mix (mostly downhill and drainage following). Open water is a
 *    barrier. Ground steeper than the profile allows is strongly avoided;
 *    an agent that steps onto it anyway may fall, and then ends at the foot
 *    of the steep ground.
 *
 * The agent stops when it reaches its target distance, runs out of time
 * (when a time since last seen is given), gets boxed in, falls, or wanders
 * too long. Its stopping point is one sample of where the subject may be
 * found.
 *
 * On featureless terrain, simulated distances reproduce the LPB statistics.
 * Terrain and trails then redistribute that probability onto the actual
 * ground.
 */

export interface SimulationParams {
  /** Number of simulated subjects. */
  agents: number;
  seed?: number;
  /** LPB straight-line distance quantiles (25/50/75/95%) in km. */
  distancesKm: number[];
  /** LPB dispersion-angle quantiles (25/50/75/95%) in degrees. */
  dispersionDeg?: number[] | null;
  /**
   * Scale on the dispersion quantiles when drawing starting headings.
   * Defaults to DISPERSION_SCALE; 1 draws headings straight from LPB.
   */
  dispersionScale?: number;
  /** Bearing of the direction of travel, degrees clockwise from north. */
  travelBearingDeg?: number | null;
  profile: MovementProfile;
  /** Optional time since last seen; caps how far agents can travel. */
  hoursElapsed?: number | null;
  /** How many agent tracks to keep for display. */
  trackCount?: number;
  /** Number of candidate headings evaluated per step. */
  headingSamples?: number;
  /**
   * Start subjects on the trail network and walk the graph (see the
   * on-route phase above). Off by default: on the incident benchmark it does
   * not yet beat plain cross-country movement.
   */
  walkTrails?: boolean;
  /**
   * With `walkTrails`: let strategies with planned navigation (route
   * traveling, view enhancing) follow a route to a destination. Default
   * true; false makes every subject decide junction by junction.
   */
  planRoutes?: boolean;
}

export type StopReason = 'distance' | 'time' | 'stuck' | 'boundary' | 'wander' | 'fall';

/** Where an agent left the route network. */
export type DepartureCause = 'enRoute' | 'junction' | 'highPoint' | 'deadEnd';

export interface TrailStats {
  /** Whether a trail/road network was available near the IPP. */
  networkNearIpp: boolean;
  /** Agents that started on the network. */
  startedOnRoute: number;
  /** Agents that started on the network and left it. */
  leftRoute: number;
  departures: Record<DepartureCause, number>;
  /** Agents (from any start) that ended on or beside the network. */
  endedOnRoute: number;
}

export interface SimulationStats {
  agents: number;
  /** Simulated straight-line distance quantiles (25/50/75/95%) in km. */
  distanceQuantilesKm: number[];
  /**
   * Simulated dispersion-angle quantiles (25/50/75/95%) in degrees: the
   * absolute angle between the direction of travel and the bearing from the
   * IPP to each end point, as in the LPB dispersion tables. Null without a
   * direction of travel. End points within one cell of the IPP are left out.
   */
  dispersionQuantilesDeg: number[] | null;
  /** Share of agents that ended on or within 1 cell of a trail or road. */
  endedNearRouteFraction: number;
  stopReasons: Record<StopReason, number>;
  strategies: Partial<Record<StrategyId, number>>;
  trail: TrailStats;
  meanPathKm: number;
  meanHours: number;
}

export interface SimulationResult {
  width: number;
  height: number;
  cellSize: number;
  /** Probability of final location per cell; sums to 1. */
  finalDensity: Float32Array;
  /** Relative frequency of agents passing through each cell; sums to 1. */
  pathDensity: Float32Array;
  /**
   * Share of all agents that ended on or beside each segment of the route
   * network (indexed like `terrain.network.segments`), or null without a
   * network. Sums to at most 1: the rest ended away from any route.
   */
  segmentDensity: Float32Array | null;
  /** Sampled agent tracks in local metres [x, y]. */
  tracks: { strategy: StrategyId; onRoute: boolean; points: [number, number][] }[];
  stats: SimulationStats;
}

export type ProgressCallback = (fraction: number) => void;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const QUANTILES = [0.25, 0.5, 0.75, 0.95];
/**
 * LPB dispersion is measured at the find location, not the starting
 * heading. Persistence, slope, trails, drainages and water bend each path,
 * so end points spread wider around the direction of travel than the
 * headings agents set out on. Starting headings are therefore drawn from
 * the LPB quantiles scaled by this factor, fitted once so that on average
 * across the calibration benchmark's terrain (all regions, profiles, trail
 * and open starts) the final dispersion matches LPB. Individual searches
 * still differ from LPB where their terrain channels or spreads subjects.
 * Refit with the sweep in tools/benchmark/calibration.bench.test.ts.
 *
 * Fit on 2026-12-11-open (120 runs, 2000 agents), median sim − LPB at
 * 25/50/75/95%: 1.0 → +10/+14/+14/+12°, 0.8 → +8/+8/0/−3°, 0.55 →
 * +6/+3/−14/−15°. One factor can't fit every quantile: narrowing cuts the
 * wide angles far more than the narrow ones, which terrain keeps ~8° too
 * wide. 0.8 is the closest overall.
 */
export const DISPERSION_SCALE = 0.8;
/** Score penalty for a step onto ground steeper than the profile allows. */
const STEEP_PENALTY = 4;
/** Extra weight on the intended heading when choosing a branch at a junction. */
const JUNCTION_INTENT = 1.5;
/** Spurs shorter than this (m) end at a viewpoint or campsite: subjects turn back. */
const MIN_DEAD_END_RUN = 100;
/** A high point only offers one chance to leave per this much walking (m). */
const HIGH_POINT_SPACING = 300;
/** How far down each branch a subject judges it at a junction (m). */
const LOOKAHEAD_M = 250;
/** Score penalty at a junction for a branch onto trail already walked. */
const WALKED_PENALTY = 1.5;
/** Planned routes reach at most this multiple of the distance tail along the network. */
const PLAN_REACH = 2.5;
/** Most destinations considered when planning a route. */
const MAX_DESTINATIONS = 4000;
/** Destinations are sought this multiple of the agent's target distance out. */
const DESTINATION_BEYOND = 1.3;
/** Score penalty for a destination nearer than the agent's target distance. */
const NEARER_PENALTY = 6;

/** Tobler's hiking function, normalised to 1 at its optimum (-5% grade). */
export function toblerFactor(grade: number): number {
  return Math.exp(-3.5 * Math.abs(grade + 0.05));
}

/**
 * Inverse-CDF sample from a piecewise-linear distribution through the given
 * quantiles, with (0, 0) at the start and `tail` at p = 1.
 */
export function sampleQuantiles(u: number, values: number[], tail: number): number {
  const ps = [0, ...QUANTILES, 1];
  const vs = [0, ...values, tail];
  for (let i = 1; i < ps.length; i++) {
    if (u <= ps[i]) {
      const t = (u - ps[i - 1]) / (ps[i] - ps[i - 1]);
      return vs[i - 1] + t * (vs[i] - vs[i - 1]);
    }
  }
  return tail;
}

/** Upper bound of the distance distribution (km): what p = 1 maps to. */
export function distanceTail(distancesKm: number[]): number {
  return distancesKm[3] * 1.3;
}

export function quantile(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function pickStrategy(rng: Random, mix: StrategyMix): StrategyId {
  const ids = Object.keys(mix) as StrategyId[];
  const weights = ids.map(id => mix[id] ?? 0);
  const i = rng.weighted(weights);
  return i < 0 ? 'random' : ids[i];
}

/** Bearing (radians clockwise from north) of the vector dx/dy. */
function bearingOf(dx: number, dy: number) {
  return Math.atan2(dx, dy);
}

export function runSimulation(
  terrain: TerrainGrid,
  params: SimulationParams,
  onProgress?: ProgressCallback,
): SimulationResult {
  const rng = new Random(params.seed ?? 1);
  const { profile } = params;
  const trail = profile.trail;
  const K = params.headingSamples ?? 16;
  const step = terrain.cellSize;
  const n = terrain.width * terrain.height;
  const finalCounts = new Float32Array(n);
  const pathCounts = new Float32Array(n);
  const trackCount = params.trackCount ?? 0;
  const tracks: SimulationResult['tracks'] = [];

  const tailKm = distanceTail(params.distancesKm);
  const maxRadius = Math.min(terrain.halfWidth, terrain.halfHeight) - step;
  const timeBudget = params.hoursElapsed != null && params.hoursElapsed > 0
    ? params.hoursElapsed * profile.movingFraction
    : Infinity;
  const travel = params.travelBearingDeg != null ? params.travelBearingDeg * DEG : null;
  const dispersion = params.dispersionDeg;
  const sense = profile.senseRadius;

  // Route network and where an agent would join it from the IPP.
  const net = terrain.network && terrain.network.edgeCount > 0 ? terrain.network : null;
  const snapRadius = Math.max(150, step * 2);
  const preferredKind = trail.trailPreference > 0 ? RouteKind.TRAIL : trail.trailPreference < 0 ? RouteKind.ROAD : undefined;
  const startPoint = net && params.walkTrails
    ? (preferredKind != null ? net.nearest(0, 0, snapRadius, preferredKind) : null) ?? net.nearest(0, 0, snapRadius)
    : null;
  const segmentCounts = net ? new Float32Array(net.segments.length) : null;
  const endBuffer = Math.max(50, step);

  const stopReasons: Record<StopReason, number> = { distance: 0, time: 0, stuck: 0, boundary: 0, wander: 0, fall: 0 };
  const strategyCounts: Partial<Record<StrategyId, number>> = {};
  const trailStats: TrailStats = {
    networkNearIpp: startPoint != null,
    startedOnRoute: 0,
    leftRoute: 0,
    departures: { enRoute: 0, junction: 0, highPoint: 0, deadEnd: 0 },
    endedOnRoute: 0,
  };
  const finalDistances = new Float32Array(params.agents);
  const finalAngles: number[] = [];
  let nearRoute = 0;
  let totalPath = 0;
  let totalHours = 0;

  const scores = new Float64Array(K);
  const weights = new Float64Array(K);
  const thetas = new Float64Array(K);
  const grades = new Float64Array(K);
  const lands = new Int8Array(K);
  const steep = new Uint8Array(K);
  const branchScores: number[] = [];
  // Strategies once off the network, with trail and road pull scaled down.
  const f = trail.offTrailRouteFactor;
  const lostStrategies = {} as Record<StrategyId, StrategyWeights>;
  for (const id of Object.keys(STRATEGIES) as StrategyId[]) {
    const w = STRATEGIES[id];
    lostStrategies[id] = {
      ...w,
      trailFollow: w.trailFollow * f,
      trailAttract: w.trailAttract * f,
      roadFollow: w.roadFollow * f,
      roadAttract: w.roadAttract * f,
    };
  }

  // Route planning on the network (see `planRoute`). One shortest-path tree
  // from the start point serves every agent: routes from the start to any
  // node are read off it.
  let agentStamp = 0;
  const walkedStamp = new Int32Array(net ? net.segments.length : 0);
  const planStamp = new Int32Array(net && startPoint ? net.nodeCount : 0);
  const planNext = new Int32Array(planStamp.length);
  let paths: { distance: Float64Array; via: Int32Array } | null = null;
  let destinations: Int32Array | null = null;
  let summits: Int32Array | null = null;
  const prepareRoutes = () => {
    const g = net!;
    paths = g.shortestPaths(startPoint!, tailKm * 1000 * PLAN_REACH);
    const dest: number[] = [];
    const high: number[] = [];
    for (let i = 0; i < g.nodeCount; i++) {
      if (!Number.isFinite(paths.distance[i])) continue;
      if (g.degree(i) !== 2) dest.push(i);
      if (g.highPoint[i]) high.push(i);
    }
    // A sample of junctions and trail ends is plenty to choose among.
    const stride = Math.max(1, Math.ceil(dest.length / MAX_DESTINATIONS));
    destinations = Int32Array.from(dest.filter((_, i) => i % stride === 0));
    summits = Int32Array.from(high);
  };
  const destWeights: number[] = [];

  /**
   * Pick a destination on the network and mark the shortest route to it
   * from the start (planStamp/planNext). Returns the destination node, or
   * -1 when there is nowhere suitable.
   *
   *  - `destination`: somewhere a little beyond the agent's target distance,
   *    in its intended direction, by a route without a long detour. Nearer
   *    places are only picked when nothing further suits.
   *  - `summit`: a high point, the nearer and more ahead the likelier.
   */
  const planRoute = (nav: 'destination' | 'summit'): number => {
    const g = net!;
    if (!paths) prepareRoutes();
    const { distance, via } = paths!;
    const candidates = nav === 'summit' ? summits! : destinations!;
    if (!candidates.length) return -1;
    const sx = startPoint!.x;
    const sy = startPoint!.y;
    let max = -Infinity;
    destWeights.length = candidates.length;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const dx = g.nodeX[c] - sx;
      const dy = g.nodeY[c] - sy;
      const r = Math.max(1, Math.hypot(dx, dy));
      const along = Math.cos(bearingOf(dx, dy) - intent);
      let score: number;
      if (nav === 'summit') {
        score = along - 2 * distance[c] / Math.max(1, targetM);
      } else {
        // The agent stops at its target distance, so somewhere nearer is
        // not where it is going.
        const detour = distance[c] / r;
        score = 3 * along - 2 * Math.abs(Math.log(r / (DESTINATION_BEYOND * Math.max(1, targetM)))) - (detour - 1);
        if (r < targetM) score -= NEARER_PENALTY;
      }
      destWeights[i] = score;
      if (score > max) max = score;
    }
    let total = 0;
    for (let i = 0; i < candidates.length; i++) {
      destWeights[i] = Math.exp(destWeights[i] - max);
      total += destWeights[i];
    }
    const goal = candidates[Math.max(0, rng.weighted(destWeights, total))];
    // Walk the tree back from the destination, marking the way forward.
    let node = goal;
    planStamp[node] = agentStamp;
    planNext[node] = -1;
    while (via[node] >= 0) {
      const e = via[node];
      const prev = g.other(e, node);
      planStamp[prev] = agentStamp;
      planNext[prev] = e;
      node = prev;
    }
    return goal;
  };

  // Per-agent state, shared by the phase functions below.
  let x = 0;
  let y = 0;
  let heading = 0;
  let intent = 0;
  let pathM = 0;
  let hours = 0;
  let targetM = 0;
  let maxPath = 0;
  let stepIndex = 0;
  let track: [number, number][] | null = null;
  let s: StrategyWeights = STRATEGIES.random;

  /** Reason to stop before the next step, or null to keep going. */
  const stopBeforeStep = (): StopReason | null => {
    if (x * x + y * y >= targetM * targetM) return 'distance';
    if (hours >= timeBudget) return 'time';
    if (pathM >= maxPath) return 'wander';
    return null;
  };

  /**
   * Fraction of a move by (dx, dy) at which the agent reaches its target
   * distance, or 1 if it doesn't. Stopping exactly on the target keeps short
   * LPB distances from overshooting by up to a whole step (one grid cell).
   */
  const fractionToTarget = (dx: number, dy: number): number => {
    const a = dx * dx + dy * dy;
    const c = x * x + y * y - targetM * targetM;
    if (a <= 0 || c >= 0) return 1;
    const end = (x + dx) * (x + dx) + (y + dy) * (y + dy) - targetM * targetM;
    if (end < 0) return 1;
    const b = 2 * (x * dx + y * dy);
    return Math.max(0, Math.min(1, (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)));
  };

  const recordStep = () => {
    stepIndex++;
    if (track && stepIndex % 2 === 0) track.push([x, y]);
  };

  /**
   * Walk the route network from the start point. Returns a stop reason, or
   * the cause of leaving the network (the agent's heading is then set to
   * the direction it leaves in).
   */
  const walkNetwork = (): { stop: StopReason } | { departed: DepartureCause } | { continued: true } => {
    const g = net!;
    const sp = startPoint!;
    agentStamp++;
    const nav = params.planRoutes === false ? 'local' : s.navigation;
    const destination = nav === 'local' ? -1 : planRoute(nav);
    let goal = destination;
    let edge = sp.edge;
    const a = g.edgeA[edge];
    const b = g.edgeB[edge];
    let to: number;
    if (goal >= 0) {
      // The planned route leaves the start edge through one of its ends.
      to = planStamp[a] === agentStamp ? a : b;
    } else {
      // Head toward whichever end of the start edge better matches the
      // intent; from the very end of a trail, the only way is along it.
      const alongAB = bearingOf(g.nodeX[b] - g.nodeX[a], g.nodeY[b] - g.nodeY[a]);
      const toB = Math.cos(alongAB - intent);
      const pA = sp.t < 0.01 && g.isDeadEnd(a) ? 0 : sp.t > 0.99 && g.isDeadEnd(b) ? 1 : 1 / (1 + Math.exp(4 * toB));
      to = rng.next() < pA ? a : b;
    }
    let from = to === a ? b : a;
    x = sp.x;
    y = sp.y;
    let lastHighPoint = -Infinity;

    const depart = (cause: DepartureCause, sideways: boolean): { departed: DepartureCause } => {
      if (sideways) {
        // Step off to one side, more often the downhill side.
        const left = heading - Math.PI / 2;
        const right = heading + Math.PI / 2;
        const zl = terrain.elevationAt(x + Math.sin(left) * step, y + Math.cos(left) * step);
        const zr = terrain.elevationAt(x + Math.sin(right) * step, y + Math.cos(right) * step);
        const pLeft = zl < zr ? 0.65 : zl > zr ? 0.35 : 0.5;
        heading = (rng.next() < pLeft ? left : right) + rng.normal() * 0.4;
      } else {
        // Carry on past the summit or the end of the trail.
        heading += rng.normal() * 0.7;
      }
      return { departed: cause };
    };

    /**
     * Choose a branch at a junction by what lies down each one: keep going
     * straight, toward `aim`, up or downhill by strategy, on the preferred
     * kind of route, and not back the way they came or along trail already
     * walked. Each branch is judged over its next LOOKAHEAD_M, not its first
     * few metres of line. `skip` is a branch to leave out (-1 for none).
     */
    const chooseBranch = (node: number, aim: number, skip: number): number => {
      const options = g.adjacency[node];
      let max = -Infinity;
      branchScores.length = options.length;
      for (let i = 0; i < options.length; i++) {
        const e = options[i];
        if (e === skip) { branchScores[i] = -Infinity; continue; }
        const look = g.lookahead(node, e, LOOKAHEAD_M);
        const bearing = bearingOf(g.nodeX[look.node] - g.nodeX[node], g.nodeY[look.node] - g.nodeY[node]);
        const branchGrade = (g.nodeZ[look.node] - g.nodeZ[node]) / Math.max(1e-6, look.lengthM);
        // Route-finding at a junction is deliberate, so intent counts for
        // more here than step to step; the rest is the wrong-turn rate.
        let score = 1.5 * Math.cos(bearing - heading) + (JUNCTION_INTENT + s.intent) * Math.cos(bearing - aim);
        score += s.downhill * 0.5 * Math.max(-3, Math.min(3, -branchGrade * 4));
        score += 0.5 * trail.trailPreference * (g.edgeKind[e] === RouteKind.TRAIL ? 1 : -1);
        if (e === edge) score -= 3;
        else if (walkedStamp[g.edgeSegment[e]] === agentStamp) score -= WALKED_PENALTY;
        branchScores[i] = score;
        if (score > max) max = score;
      }
      if (max === -Infinity) return edge;
      let total = 0;
      for (let i = 0; i < options.length; i++) {
        branchScores[i] = Math.exp(branchScores[i] - max);
        total += branchScores[i];
      }
      return options[Math.max(0, rng.weighted(branchScores, total))];
    };

    for (;;) {
      walkedStamp[g.edgeSegment[edge]] = agentStamp;
      const zFrom = g.nodeZ[from];
      const zTo = g.nodeZ[to];
      const edgeLen = Math.max(1e-6, g.edgeLength[edge]);
      const grade = (zTo - zFrom) / edgeLen;
      const speedKmh = Math.max(0.2, profile.speedKmh * profile.trailSpeedFactor * toblerFactor(grade) / toblerFactor(0));
      const tx = g.nodeX[to];
      const ty = g.nodeY[to];
      heading = bearingOf(tx - g.nodeX[from], ty - g.nodeY[from]);
      let remaining = Math.hypot(tx - x, ty - y);
      while (remaining > 1e-6) {
        const stop = stopBeforeStep();
        if (stop) return { stop };
        const here = terrain.indexAt(x, y);
        if (here < 0) return { stop: 'boundary' };
        let d = Math.min(step, remaining);
        const reach = fractionToTarget(((tx - x) / remaining) * d, ((ty - y) / remaining) * d);
        d *= reach;
        if (trail.departPerKm > 0 && rng.next() < 1 - Math.exp(-trail.departPerKm * d / 1000)) {
          return depart('enRoute', true);
        }
        pathCounts[here] += d / step;
        const t = d / remaining;
        x += (tx - x) * t;
        y += (ty - y) * t;
        remaining -= d;
        pathM += d;
        hours += d / 1000 / speedKmh;
        recordStep();
        if (reach < 1) return { stop: 'distance' };
      }

      // Arrived at a node.
      const node = to;
      if (node === goal) goal = -1;
      if (g.highPoint[node] && pathM - lastHighPoint > HIGH_POINT_SPACING) {
        lastHighPoint = pathM;
        if (rng.next() < trail.departAtHighPoint) return depart('highPoint', false);
      }
      const options = g.adjacency[node];
      let next: number;
      if (options.length <= 1) {
        // Past the edge of the loaded data: carry on as if the trail went on.
        if (g.atCoverageEdge(node)) return { continued: true };
        const run = g.segments[g.edgeSegment[edge]]?.lengthM ?? 0;
        if (run >= MIN_DEAD_END_RUN && rng.next() < trail.departAtDeadEnd) return depart('deadEnd', false);
        // Turn back, and from now on head back the way they came.
        next = edge;
        intent = heading + Math.PI;
        goal = -1;
      } else if (options.length === 2) {
        // A bend, not a decision: carry on along the trail.
        next = options[0] === edge ? options[1] : options[0];
      } else {
        if (rng.next() < trail.departAtJunction) return depart('junction', true);
        const planned = goal >= 0 && planStamp[node] === agentStamp ? planNext[node] : -1;
        if (planned >= 0 && planned !== edge) {
          // On the planned route: take the planned branch, or by mistake
          // one that looks right.
          next = rng.next() < trail.wrongTurn ? chooseBranch(node, intent, planned) : planned;
        } else if (goal >= 0) {
          // Off the route after a wrong turn: head for the destination.
          next = chooseBranch(node, bearingOf(g.nodeX[goal] - g.nodeX[node], g.nodeY[goal] - g.nodeY[node]), -1);
        } else {
          next = chooseBranch(node, intent, -1);
        }
      }
      edge = next;
      from = node;
      to = g.other(next, node);
    }
  };

  /** Step cross-country until a stop condition. */
  const walkOffRoute = (): StopReason => {
    for (;;) {
      const stop = stopBeforeStep();
      if (stop) return stop;

      const here = terrain.indexAt(x, y);
      if (here < 0) return 'boundary';
      pathCounts[here] += 1;
      const z0 = terrain.elevationAt(x, y);
      const landHere = terrain.land[here];
      const onTrail = landHere === Land.TRAIL;
      const onRoad = landHere === Land.ROAD;

      // Sense nearby linear features (distance + unit vector toward them).
      let tPull = 0, tgx = 0, tgy = 0;
      if (s.trailAttract > 0 && !onTrail) {
        const [d, gx, gy] = terrain.sampleField(terrain.trailDistance, x, y);
        if (d < sense) { tPull = s.trailAttract * (1 - d / sense); tgx = gx; tgy = gy; }
      }
      let rPull = 0, rgx = 0, rgy = 0;
      if (s.roadAttract > 0 && !onRoad) {
        const [d, gx, gy] = terrain.sampleField(terrain.roadDistance, x, y);
        if (d < sense) { rPull = s.roadAttract * (1 - d / sense); rgx = gx; rgy = gy; }
      }
      let wPull = 0, wgx = 0, wgy = 0;
      if (s.streamAttract > 0 && landHere !== Land.STREAM) {
        const [d, gx, gy] = terrain.sampleField(terrain.streamDistance, x, y);
        if (d < sense * 1.5) { wPull = s.streamAttract * (1 - d / (sense * 1.5)); wgx = gx; wgy = gy; }
      }

      const offset = rng.next() * (TAU / K);
      let maxScore = -Infinity;
      let anyInside = false;
      let any = false;
      for (let k = 0; k < K; k++) {
        const theta = offset + (k * TAU) / K;
        thetas[k] = theta;
        steep[k] = 0;
        const sx = Math.sin(theta);
        const sy = Math.cos(theta);
        const nx = x + sx * step;
        const ny = y + sy * step;
        const ni = terrain.indexAt(nx, ny);
        if (ni < 0) { scores[k] = -Infinity; continue; }
        anyInside = true;
        const land = terrain.land[ni];
        lands[k] = land;
        if (land === Land.WATER) { scores[k] = -Infinity; continue; }
        const grade = (terrain.elevationAt(nx, ny) - z0) / step;
        grades[k] = grade;

        let score = s.persistence * Math.cos(theta - heading) + s.intent * Math.cos(theta - intent);
        score += s.slopeAversion * -3.5 * (Math.abs(grade + 0.05) - 0.05);
        score += s.downhill * Math.max(-3, Math.min(3, -grade * 4));
        if (land === Land.TRAIL) score += s.trailFollow * (onTrail ? 1 : 0.7);
        else if (land === Land.ROAD) score += s.roadFollow * (onRoad ? 1 : 0.7);
        else if (land === Land.STREAM) score += s.streamAttract * 0.8;
        if (tPull) score += tPull * (sx * tgx + sy * tgy);
        if (rPull) score += rPull * (sx * rgx + sy * rgy);
        if (wPull) score += wPull * (sx * wgx + sy * wgy);
        // Roads and trails are graded, so steepness there is less of a hazard.
        const onRoute = land === Land.TRAIL || land === Land.ROAD;
        if (Math.abs(grade) > profile.maxGrade * (onRoute ? 1.5 : 1)) {
          steep[k] = 1;
          score -= STEEP_PENALTY;
        }
        scores[k] = score;
        if (score > maxScore) maxScore = score;
        any = true;
      }

      if (!any) return anyInside ? 'stuck' : 'boundary';

      let total = 0;
      for (let k = 0; k < K; k++) {
        const w = scores[k] === -Infinity ? 0 : Math.exp(scores[k] - maxScore);
        weights[k] = w;
        total += w;
      }
      const k = rng.weighted(weights, total);
      heading = thetas[k];
      const dx = Math.sin(heading) * step;
      const dy = Math.cos(heading) * step;
      const f = fractionToTarget(dx, dy);
      x += dx * f;
      y += dy * f;
      pathM += step * f;
      const routeSpeed = lands[k] === Land.TRAIL || lands[k] === Land.ROAD ? profile.trailSpeedFactor : 1;
      const speedKmh = Math.max(0.2, profile.speedKmh * toblerFactor(grades[k]) / toblerFactor(0) * routeSpeed);
      hours += (step * f) / 1000 / speedKmh;
      recordStep();
      // Stopped short of the next cell, so no fall.
      if (f < 1) return 'distance';
      if (steep[k] && rng.next() < profile.fallChance) {
        slideDown();
        return 'fall';
      }
    }
  };

  /** After a fall, follow the steepest descent to the foot of the steep ground. */
  const slideDown = () => {
    for (let i = 0; i < 30; i++) {
      const z0 = terrain.elevationAt(x, y);
      let bestDrop = 0;
      let bx = x;
      let by = y;
      for (let k = 0; k < 8; k++) {
        const a = (k * TAU) / 8;
        const nx = x + Math.sin(a) * step;
        const ny = y + Math.cos(a) * step;
        const ni = terrain.indexAt(nx, ny);
        if (ni < 0 || terrain.land[ni] === Land.WATER) continue;
        const drop = (z0 - terrain.elevationAt(nx, ny)) / step;
        if (drop > bestDrop) { bestDrop = drop; bx = nx; by = ny; }
      }
      if (bestDrop < profile.maxGrade * 0.5) break;
      x = bx;
      y = by;
      if (track) track.push([x, y]);
    }
  };

  const progressEvery = Math.max(1, Math.floor(params.agents / 50));

  for (let ai = 0; ai < params.agents; ai++) {
    targetM = Math.min(maxRadius, sampleQuantiles(rng.next(), params.distancesKm, tailKm) * 1000);

    if (travel != null && dispersion && dispersion.length === 4) {
      const scale = params.dispersionScale ?? DISPERSION_SCALE;
      const dev = sampleQuantiles(rng.next(), dispersion.map(v => v * scale), 180 * scale) * DEG;
      intent = travel + (rng.next() < 0.5 ? -dev : dev);
    } else {
      intent = rng.next() * TAU;
    }

    let strategyId = pickStrategy(rng, profile.strategies);
    s = STRATEGIES[strategyId];

    x = 0;
    y = 0;
    heading = intent + rng.normal() * 0.3;
    pathM = 0;
    hours = 0;
    maxPath = targetM * 8 + 2000;
    stepIndex = 0;
    track = ai < trackCount ? [[0, 0]] : null;

    let reason: StopReason | null = null;
    const startsOnRoute = startPoint != null && rng.next() < trail.start;
    if (startsOnRoute) {
      trailStats.startedOnRoute++;
      if (track) track.push([startPoint.x, startPoint.y]);
      const outcome = walkNetwork();
      if ('stop' in outcome) {
        reason = outcome.stop;
      } else if ('departed' in outcome) {
        trailStats.leftRoute++;
        trailStats.departures[outcome.departed]++;
        // Once off the trail the subject is lost: the intent is now the
        // direction they left in, and they move by the off-trail mix.
        strategyId = pickStrategy(rng, trail.offTrail);
        s = lostStrategies[strategyId];
        intent = heading;
      }
    }
    if (reason == null) reason = walkOffRoute();
    strategyCounts[strategyId] = (strategyCounts[strategyId] ?? 0) + 1;

    const end = terrain.indexAt(x, y);
    if (end >= 0) {
      finalCounts[end] += 1;
      const near = Math.min(terrain.trailDistance[end], terrain.roadDistance[end]);
      if (near <= step * 1.5) nearRoute++;
    }
    if (net) {
      const hit = net.nearest(x, y, endBuffer);
      if (hit) {
        trailStats.endedOnRoute++;
        const seg = net.edgeSegment[hit.edge];
        if (seg >= 0) segmentCounts![seg] += 1;
      }
    }
    stopReasons[reason]++;
    finalDistances[ai] = Math.hypot(x, y) / 1000;
    if (travel != null && Math.hypot(x, y) > step) {
      const diff = Math.abs(((bearingOf(x, y) - travel) % TAU + TAU + Math.PI) % TAU - Math.PI);
      finalAngles.push(diff / DEG);
    }
    totalPath += pathM;
    totalHours += hours;
    if (track) {
      track.push([x, y]);
      tracks.push({ strategy: strategyId, onRoute: startsOnRoute, points: track });
    }
    if (onProgress && (ai + 1) % progressEvery === 0) onProgress((ai + 1) / params.agents);
  }

  normalize(finalCounts);
  normalize(pathCounts);
  if (segmentCounts && params.agents) for (let i = 0; i < segmentCounts.length; i++) segmentCounts[i] /= params.agents;
  finalDistances.sort();

  return {
    width: terrain.width,
    height: terrain.height,
    cellSize: terrain.cellSize,
    finalDensity: finalCounts,
    pathDensity: pathCounts,
    segmentDensity: segmentCounts,
    tracks,
    stats: {
      agents: params.agents,
      distanceQuantilesKm: QUANTILES.map(q => quantile(finalDistances, q)),
      dispersionQuantilesDeg: travel != null && finalAngles.length
        ? (finalAngles.sort((a, b) => a - b), QUANTILES.map(q => quantile(finalAngles, q)))
        : null,
      endedNearRouteFraction: params.agents ? nearRoute / params.agents : 0,
      stopReasons,
      strategies: strategyCounts,
      trail: trailStats,
      meanPathKm: params.agents ? totalPath / params.agents / 1000 : 0,
      meanHours: params.agents ? totalHours / params.agents : 0,
    },
  };
}

function normalize(arr: Float32Array) {
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  if (sum > 0) for (let i = 0; i < arr.length; i++) arr[i] /= sum;
}
