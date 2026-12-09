import Random from './random';
import TerrainGrid, { Land } from './TerrainGrid';
import { STRATEGIES, type MovementProfile, type StrategyId, type StrategyWeights } from './strategies';

/**
 * Monte Carlo lost-person movement engine.
 *
 * Each agent:
 *  1. draws a target straight-line distance from the LPB distance quantiles
 *     for the chosen behavior profile,
 *  2. draws an intended heading from the LPB dispersion quantiles around the
 *     direction of travel (uniform when no direction is set),
 *  3. draws a movement strategy (route, direction, downhill, and so on) from
 *     the profile's strategy mix,
 *  4. takes fixed-length steps. At each step it picks a heading by sampling
 *     candidate directions weighted by persistence, intent, slope effort
 *     (Tobler's hiking function), up/downhill preference, and attraction to
 *     trails, roads and drainages it senses nearby. Open water and cliffs
 *     are barriers.
 *
 * The agent stops when it reaches its target distance, runs out of time
 * (when a time since last seen is given), gets boxed in, or wanders too long.
 * Its stopping point is one sample of where the subject may be found.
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
  /** Bearing of the direction of travel, degrees clockwise from north. */
  travelBearingDeg?: number | null;
  profile: MovementProfile;
  /** Optional time since last seen; caps how far agents can travel. */
  hoursElapsed?: number | null;
  /** How many agent tracks to keep for display. */
  trackCount?: number;
  /** Number of candidate headings evaluated per step. */
  headingSamples?: number;
}

export type StopReason = 'distance' | 'time' | 'stuck' | 'boundary' | 'wander';

export interface SimulationStats {
  agents: number;
  /** Simulated straight-line distance quantiles (25/50/75/95%) in km. */
  distanceQuantilesKm: number[];
  /** Share of agents that ended on or within 1 cell of a trail or road. */
  endedNearRouteFraction: number;
  stopReasons: Record<StopReason, number>;
  strategies: Partial<Record<StrategyId, number>>;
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
  /** Sampled agent tracks in local metres [x, y]. */
  tracks: { strategy: StrategyId; points: [number, number][] }[];
  stats: SimulationStats;
}

export type ProgressCallback = (fraction: number) => void;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const QUANTILES = [0.25, 0.5, 0.75, 0.95];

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

function pickStrategy(rng: Random, mix: MovementProfile['strategies']): StrategyId {
  const ids = Object.keys(mix) as StrategyId[];
  const weights = ids.map(id => mix[id] ?? 0);
  const i = rng.weighted(weights);
  return i < 0 ? 'random' : ids[i];
}

export function runSimulation(
  terrain: TerrainGrid,
  params: SimulationParams,
  onProgress?: ProgressCallback,
): SimulationResult {
  const rng = new Random(params.seed ?? 1);
  const { profile } = params;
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

  const stopReasons: Record<StopReason, number> = { distance: 0, time: 0, stuck: 0, boundary: 0, wander: 0 };
  const strategyCounts: Partial<Record<StrategyId, number>> = {};
  const finalDistances = new Float32Array(params.agents);
  let nearRoute = 0;
  let totalPath = 0;
  let totalHours = 0;

  const scores = new Float64Array(K);
  const weights = new Float64Array(K);
  const thetas = new Float64Array(K);
  const grades = new Float64Array(K);
  const lands = new Int8Array(K);

  const progressEvery = Math.max(1, Math.floor(params.agents / 50));

  for (let a = 0; a < params.agents; a++) {
    const targetM = Math.min(maxRadius, sampleQuantiles(rng.next(), params.distancesKm, tailKm) * 1000);

    let intent: number;
    if (travel != null && dispersion && dispersion.length === 4) {
      const dev = sampleQuantiles(rng.next(), dispersion, 180) * DEG;
      intent = travel + (rng.next() < 0.5 ? -dev : dev);
    } else {
      intent = rng.next() * TAU;
    }

    const strategyId = pickStrategy(rng, profile.strategies);
    strategyCounts[strategyId] = (strategyCounts[strategyId] ?? 0) + 1;
    const s: StrategyWeights = STRATEGIES[strategyId];

    let x = 0;
    let y = 0;
    let heading = intent + rng.normal() * 0.3;
    let pathM = 0;
    let hours = 0;
    const maxPath = targetM * 8 + 2000;
    let reason: StopReason = 'distance';
    const track: [number, number][] | null = a < trackCount ? [[0, 0]] : null;
    let stepIndex = 0;

    for (;;) {
      if (x * x + y * y >= targetM * targetM) { reason = 'distance'; break; }
      if (hours >= timeBudget) { reason = 'time'; break; }
      if (pathM >= maxPath) { reason = 'wander'; break; }

      const here = terrain.indexAt(x, y);
      if (here < 0) { reason = 'boundary'; break; }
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
        // Roads and trails are graded, so steepness there is less of a barrier.
        const onRoute = land === Land.TRAIL || land === Land.ROAD;
        if (Math.abs(grade) > profile.maxGrade * (onRoute ? 1.5 : 1)) { scores[k] = -Infinity; continue; }

        let score = s.persistence * Math.cos(theta - heading) + s.intent * Math.cos(theta - intent);
        score += s.slopeAversion * -3.5 * (Math.abs(grade + 0.05) - 0.05);
        score += s.downhill * Math.max(-3, Math.min(3, -grade * 4));
        if (land === Land.TRAIL) score += s.trailFollow * (onTrail ? 1 : 0.7);
        else if (land === Land.ROAD) score += s.roadFollow * (onRoad ? 1 : 0.7);
        else if (land === Land.STREAM) score += s.streamAttract * 0.8;
        if (tPull) score += tPull * (sx * tgx + sy * tgy);
        if (rPull) score += rPull * (sx * rgx + sy * rgy);
        if (wPull) score += wPull * (sx * wgx + sy * wgy);
        scores[k] = score;
        if (score > maxScore) maxScore = score;
        any = true;
      }

      if (!any) { reason = anyInside ? 'stuck' : 'boundary'; break; }

      let total = 0;
      for (let k = 0; k < K; k++) {
        const w = scores[k] === -Infinity ? 0 : Math.exp(scores[k] - maxScore);
        weights[k] = w;
        total += w;
      }
      const k = rng.weighted(weights, total);
      heading = thetas[k];
      x += Math.sin(heading) * step;
      y += Math.cos(heading) * step;
      pathM += step;
      const routeSpeed = lands[k] === Land.TRAIL || lands[k] === Land.ROAD ? profile.trailSpeedFactor : 1;
      const speedKmh = Math.max(0.2, profile.speedKmh * toblerFactor(grades[k]) / toblerFactor(0) * routeSpeed);
      hours += step / 1000 / speedKmh;
      stepIndex++;
      if (track && stepIndex % 2 === 0) track.push([x, y]);
    }

    const end = terrain.indexAt(x, y);
    if (end >= 0) {
      finalCounts[end] += 1;
      const near = Math.min(terrain.trailDistance[end], terrain.roadDistance[end]);
      if (near <= step * 1.5) nearRoute++;
    }
    stopReasons[reason]++;
    finalDistances[a] = Math.hypot(x, y) / 1000;
    totalPath += pathM;
    totalHours += hours;
    if (track) {
      track.push([x, y]);
      tracks.push({ strategy: strategyId, points: track });
    }
    if (onProgress && (a + 1) % progressEvery === 0) onProgress((a + 1) / params.agents);
  }

  normalize(finalCounts);
  normalize(pathCounts);
  finalDistances.sort();

  return {
    width: terrain.width,
    height: terrain.height,
    cellSize: terrain.cellSize,
    finalDensity: finalCounts,
    pathDensity: pathCounts,
    tracks,
    stats: {
      agents: params.agents,
      distanceQuantilesKm: QUANTILES.map(q => quantile(finalDistances, q)),
      endedNearRouteFraction: params.agents ? nearRoute / params.agents : 0,
      stopReasons,
      strategies: strategyCounts,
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
