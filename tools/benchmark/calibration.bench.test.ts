/**
 * Calibration backtest: does the simulation, run on real terrain, still
 * reproduce the Lost Person Behavior statistics it is built from?
 *
 * Incident records with known find locations are few and imprecise, so this
 * backtest doesn't fit to them. Instead it samples last known points across
 * representative terrain, runs the simulation for several profiles with a
 * random direction of travel, and compares where simulated subjects end up
 * with the LPB tables:
 *
 *  - distance rings: simulated straight-line distance quantiles (25/50/75/95%)
 *    against the profile's LPB distances, as a ratio (1 = exact);
 *  - dispersion: simulated angle between the direction of travel and the
 *    bearing to each end point, against the LPB dispersion quantiles, as a
 *    difference in degrees (0 = exact).
 *
 * On featureless ground the engine reproduces both by construction (see the
 * unit tests). On real ground, terrain, trails, water and the movement
 * heuristics move subjects around; this measures how far. It can't validate
 * the heuristics themselves (where on the ground probability goes), only
 * that they keep the statistics intact.
 *
 * Half the points are moved onto a nearby trail, like a trailhead start.
 * Their direction of travel runs along that trail (whichever way is nearer
 * the point's random bearing), as a planner would set it for a subject
 * last seen on a trail; open points keep the random bearing.
 * Points are seeded, so live runs are reproducible as long as the map data
 * doesn't change; stored generations are reproducible exactly.
 *
 *   npm run benchmark -- calibration
 *   BENCH_DISPERSION_SCALE=0.6 npm run benchmark -- calibration
 *   BENCH_POINTS=2 BENCH_PROFILES=hiker,dementia npm run benchmark -- calibration
 *   BENCH_TERRAIN=2026-12-11 npm run benchmark -- calibration
 *   BENCH_TERRAIN=live npm run benchmark -- calibration
 *
 * Runs on the newest stored terrain generation (see snapshot.bench.test.ts
 * and terrainStore.ts), or the one named in BENCH_TERRAIN; with
 * BENCH_TERRAIN=live, or no generation stored, it samples and fetches the
 * terrain instead (BENCH_SOURCE=open, the default, or mapbox), which takes
 * several minutes. Run one benchmark at a time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { getDispersionAngles } from '../../src/services/simulation/dispersion';
import { requiredRadius, simulateOnTerrain } from '../../src/services/simulation/simulate';
import { DISPERSION_SCALE, type StopReason } from '../../src/services/simulation/engine';
import type TerrainGrid from '../../src/services/simulation/TerrainGrid';
import { DEFAULT_PROFILES, REGIONS, createSource, regionBehaviors, round, samplePoints, type SampledPoint, type TerrainSourceName } from './sampling';
import { loadSnapshot, readManifest, resolveGeneration, listGenerations } from './terrainStore';

/** Within these, a quantile counts as matching the LPB table. */
const DISTANCE_TOLERANCE = 0.2; // ±20%
const DISPERSION_TOLERANCE_DEG = 15;

interface Run {
  region: string;
  stratum: string;
  lkp: { lng: number; lat: number; onTrail: boolean };
  travelBearingDeg: number;
  hierarchy: string[];
  lpbDistancesKm: number[];
  simDistancesKm: number[];
  /** sim / LPB per quantile; null where the LPB value is missing. */
  distanceRatio: (number | null)[];
  lpbDispersionDeg: number[];
  simDispersionDeg: number[];
  /** sim − LPB per quantile, degrees. */
  dispersionDiffDeg: number[];
  stopReasons: Record<StopReason, number>;
  startedOnTrail: number;
  warnings: string[];
}

it('backtests the simulation against the LPB distance and dispersion tables', async () => {
  const pointsPerRegion = Number(process.env.BENCH_POINTS ?? 2);
  const seed = Number(process.env.BENCH_SEED ?? 1);
  const agents = Number(process.env.BENCH_AGENTS ?? 3000);
  const dispersionScale = process.env.BENCH_DISPERSION_SCALE ? Number(process.env.BENCH_DISPERSION_SCALE) : undefined;
  const profileOverrides = process.env.BENCH_PROFILE ? JSON.parse(process.env.BENCH_PROFILE) : undefined;
  const profiles = process.env.BENCH_PROFILES?.split(',') ?? DEFAULT_PROFILES;

  // Stored terrain by default; BENCH_TERRAIN=live fetches it (BENCH_SOURCE
  // open or mapbox).
  const sourceName = (process.env.BENCH_SOURCE ?? 'open') as TerrainSourceName;
  const terrain = process.env.BENCH_TERRAIN ?? (listGenerations(sourceName).length ? 'latest' : 'live');
  const generation = terrain === 'live' ? null : resolveGeneration(terrain, sourceName);
  const points = generation
    ? storedPoints(generation, pointsPerRegion)
    : samplePoints({ seed, pointsPerRegion, profiles, source: createSource(sourceName) });
  console.log(`Terrain: ${generation ? `generation ${generation}` : `live from ${sourceName}`}`);
  const runs: Run[] = [];
  let skipped = 0;

  for await (const { point, grid } of points) {
    const region = REGIONS.find(r => r.name === point.region)!;
    const lkp = point.lkp;
    const onTrail = point.onTrail;
    const travelBearingDeg = onTrail ? alongTrail(grid, point.travelBearingDeg) : point.travelBearingDeg;
    // A direction marker 1 km along the bearing.
    const direction = grid.projection.toLngLat(
      Math.sin((travelBearingDeg * Math.PI) / 180) * 1000,
      Math.cos((travelBearingDeg * Math.PI) / 180) * 1000,
    );
    const usable = regionBehaviors(region, profiles).filter(b => {
      // Stored terrain only reaches as far as the profiles it was taken for.
      const fits = requiredRadius(b.distances) <= point.radiusM + 1;
      if (!fits) skipped++;
      return fits;
    });
    for (const behavior of usable) {
      const lpbDispersionDeg = getDispersionAngles(behavior.hierarchy);
      const out = simulateOnTerrain(grid, {
        ipp: lkp,
        direction,
        behavior: { hierarchy: behavior.hierarchy, distances: behavior.distances, dispersionAngles: lpbDispersionDeg },
        agents,
        seed: seed + runs.length,
        trackCount: 0,
        profile: profileOverrides,
        dispersionScale,
      });
      const simDispersionDeg = out.stats.dispersionQuantilesDeg ?? [];
      const run: Run = {
        region: region.name,
        stratum: `${region.environment}/${region.terrain}`,
        lkp: { lng: round(lkp.lng, 5), lat: round(lkp.lat, 5), onTrail },
        travelBearingDeg: Math.round(travelBearingDeg),
        hierarchy: behavior.hierarchy,
        lpbDistancesKm: behavior.distances,
        simDistancesKm: out.stats.distanceQuantilesKm.map(v => round(v, 2)),
        distanceRatio: behavior.distances.map((d, i) => (d > 0 ? round(out.stats.distanceQuantilesKm[i] / d, 3) : null)),
        lpbDispersionDeg,
        simDispersionDeg: simDispersionDeg.map(v => round(v, 1)),
        dispersionDiffDeg: simDispersionDeg.map((v, i) => round(v - lpbDispersionDeg[i], 1)),
        stopReasons: out.stats.stopReasons,
        startedOnTrail: out.stats.trail.startedOnRoute,
        warnings: point.warnings,
      };
      runs.push(run);
      console.log(
        `${region.name.padEnd(30)} ${behavior.hierarchy.join('/').padEnd(26)} ${onTrail ? 'trail' : 'open '}` +
        ` dist×[${run.distanceRatio.map(v => (v == null ? '  - ' : v.toFixed(2))).join(' ')}]` +
        ` disp°[${run.dispersionDiffDeg.map(v => v.toFixed(0).padStart(4)).join(' ')}]`,
      );
    }
  }

  if (skipped) console.log(`Skipped ${skipped} profile runs whose distance rings reach past the stored terrain.`);
  const summary = summarize(runs, {
    terrain: generation ?? `live-${sourceName}`,
    dispersionScale: dispersionScale ?? DISPERSION_SCALE,
    profileOverrides: profileOverrides ?? null,
    pointsPerRegion,
    seed: generation ? readManifest(generation).seed : seed,
    agents,
  });
  console.log(JSON.stringify(summary, null, 1));
  const outDir = path.resolve(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `calibration-${Date.now()}.json`), JSON.stringify({ summary, runs }, null, 1));
}, 2 * 60 * 60 * 1000);

/** The points of a stored generation, up to `pointsPerRegion` per region. */
async function* storedPoints(generation: string, pointsPerRegion: number): AsyncGenerator<SampledPoint> {
  const manifest = readManifest(generation);
  const taken = new Map<string, number>();
  for (const point of manifest.points) {
    const n = taken.get(point.region) ?? 0;
    if (n >= pointsPerRegion) continue;
    taken.set(point.region, n + 1);
    yield { point, grid: loadSnapshot(generation, point) };
  }
}

function median(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function summarizeGroup(runs: Run[]) {
  const q = [0, 1, 2, 3];
  const ratios = q.map(i => runs.map(r => r.distanceRatio[i]).filter((v): v is number => v != null));
  const diffs = q.map(i => runs.map(r => r.dispersionDiffDeg[i]).filter(v => Number.isFinite(v)));
  const distanceOk = runs.filter(r =>
    r.distanceRatio.every(v => v == null || Math.abs(v - 1) <= DISTANCE_TOLERANCE),
  ).length;
  const dispersionOk = runs.filter(r =>
    r.dispersionDiffDeg.length === 4 && r.dispersionDiffDeg.every(v => Math.abs(v) <= DISPERSION_TOLERANCE_DEG),
  ).length;
  const stops = runs.reduce<Record<string, number>>((acc, r) => {
    for (const [k, v] of Object.entries(r.stopReasons)) acc[k] = (acc[k] ?? 0) + v;
    return acc;
  }, {});
  const totalStops = Object.values(stops).reduce((a, b) => a + b, 0) || 1;
  return {
    runs: runs.length,
    /** Median sim/LPB distance ratio at 25/50/75/95%. */
    medianDistanceRatio: ratios.map(v => median(v)),
    /** Median sim − LPB dispersion difference (degrees) at 25/50/75/95%. */
    medianDispersionDiffDeg: diffs.map(v => median(v)),
    /** Share of runs with every distance quantile within ±20%. */
    distanceWithinTolerance: round(distanceOk / (runs.length || 1), 2),
    /** Share of runs with every dispersion quantile within ±15°. */
    dispersionWithinTolerance: round(dispersionOk / (runs.length || 1), 2),
    stopReasonShare: Object.fromEntries(Object.entries(stops).map(([k, v]) => [k, round(v / totalStops, 3)])),
  };
}

function summarize(runs: Run[], settings: Record<string, unknown>) {
  const by = <K extends string>(key: (r: Run) => K) => {
    const groups: Partial<Record<K, Run[]>> = {};
    for (const r of runs) (groups[key(r)] ??= []).push(r);
    return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarizeGroup(v as Run[])]));
  };
  return {
    settings,
    overall: summarizeGroup(runs),
    byProfile: by(r => r.hierarchy[0]),
    byStart: by(r => (r.lkp.onTrail ? 'trail' : 'open')),
    byTerrain: by(r => r.stratum),
  };
}

/**
 * Bearing (degrees) along the trail or road nearest the IPP, in whichever of
 * its two directions is nearer `bearingDeg`; `bearingDeg` itself when there
 * is no route within 150 m.
 */
function alongTrail(grid: TerrainGrid, bearingDeg: number): number {
  const net = grid.network;
  const hit = net?.nearest(0, 0, 150);
  if (!net || !hit) return bearingDeg;
  const a = net.edgeA[hit.edge];
  const b = net.edgeB[hit.edge];
  const along = (Math.atan2(net.nodeX[b] - net.nodeX[a], net.nodeY[b] - net.nodeY[a]) * 180) / Math.PI;
  const diff = (d: number) => Math.abs((((d - bearingDeg) % 360) + 540) % 360 - 180);
  const pick = diff(along) <= diff(along + 180) ? along : along + 180;
  return ((pick % 360) + 360) % 360;
}
