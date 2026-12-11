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
 * Points are seeded, so runs are reproducible.
 *
 *   npm run benchmark -- calibration
 *   BENCH_WALK_TRAILS=1 npm run benchmark -- calibration
 *   BENCH_POINTS=2 BENCH_PROFILES=hiker,dementia npm run benchmark -- calibration
 *
 * Needs Mapbox access and takes several minutes. Run one benchmark at a time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import config from '../../src/config/env';
import MapboxTerrainProvider from '../../src/services/simulation/MapboxTerrainProvider';
import Random from '../../src/services/simulation/random';
import { Land } from '../../src/services/simulation/TerrainGrid';
import { RouteKind } from '../../src/services/simulation/TrailNetwork';
import { getDispersionAngles } from '../../src/services/simulation/dispersion';
import { requiredRadius, simulateOnTerrain } from '../../src/services/simulation/simulate';
import type { StopReason } from '../../src/services/simulation/engine';
import BehaviorProfiles from '../../src/services/statistics/StatisticalBehaviorProfiles';
import { decodePng } from './png';

interface Region {
  name: string;
  environment: 'temperate' | 'dry';
  terrain: 'mtn' | 'flat';
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
}

/** Backcountry areas sampled for last known points. */
const REGIONS: Region[] = [
  { name: 'White Mountains, NH', environment: 'temperate', terrain: 'mtn', bbox: [-71.6, 44.0, -71.15, 44.35] },
  { name: 'Great Smoky Mountains, TN/NC', environment: 'temperate', terrain: 'mtn', bbox: [-83.75, 35.5, -83.2, 35.75] },
  { name: 'Olympic Mountains, WA', environment: 'temperate', terrain: 'mtn', bbox: [-123.7, 47.6, -123.2, 47.95] },
  { name: 'Front Range, CO', environment: 'temperate', terrain: 'mtn', bbox: [-105.8, 40.2, -105.5, 40.5] },
  { name: 'Pine Barrens, NJ', environment: 'temperate', terrain: 'flat', bbox: [-74.75, 39.7, -74.4, 39.95] },
  { name: 'Northwoods, WI', environment: 'temperate', terrain: 'flat', bbox: [-89.8, 45.8, -89.3, 46.1] },
  { name: 'Superstition Mountains, AZ', environment: 'dry', terrain: 'mtn', bbox: [-111.45, 33.4, -111.15, 33.6] },
  { name: 'San Gabriel Mountains, CA', environment: 'dry', terrain: 'mtn', bbox: [-118.1, 34.25, -117.75, 34.4] },
  { name: 'Mojave, CA', environment: 'dry', terrain: 'flat', bbox: [-116.2, 33.85, -115.8, 34.05] },
  { name: 'Tularosa Basin, NM', environment: 'dry', terrain: 'flat', bbox: [-106.4, 32.75, -106.15, 32.95] },
];

const DEFAULT_PROFILES = ['hiker', 'hunter', 'child4to6', 'dementia', 'despondent', 'angler'];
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
  const walkTrails = process.env.BENCH_WALK_TRAILS === '1';
  const profileOverrides = process.env.BENCH_PROFILE ? JSON.parse(process.env.BENCH_PROFILE) : undefined;
  const profiles = process.env.BENCH_PROFILES?.split(',') ?? DEFAULT_PROFILES;

  const provider = new MapboxTerrainProvider({
    accessToken: process.env.MAPBOX_ACCESS_TOKEN || config.mapboxPublicKey,
    decodeImage: async blob => decodePng(Buffer.from(await blob.arrayBuffer())),
  });
  const behaviors = new BehaviorProfiles();
  const rng = new Random(seed);
  const runs: Run[] = [];

  for (const region of REGIONS) {
    const regionBehaviors = profiles.map(p => behaviors.getClosestBehaviorByHierarchy([p, region.environment, region.terrain]));
    const usable = regionBehaviors.filter(b => b.distances?.[3] > 0);
    const radius = Math.max(...usable.map(b => requiredRadius(b.distances)));

    for (let k = 0; k < pointsPerRegion; k++) {
      // Sample a point on dry land; half the time move it onto a nearby trail.
      const [w, s, e, n] = region.bbox;
      let lkp = { lng: 0, lat: 0 };
      let loaded: Awaited<ReturnType<MapboxTerrainProvider['load']>> | null = null;
      let onTrail = false;
      for (let attempt = 0; attempt < 8 && !loaded; attempt++) {
        lkp = { lng: w + rng.next() * (e - w), lat: s + rng.next() * (n - s) };
        const candidate = await provider.load(lkp, radius);
        if (nearWater(candidate.grid)) continue;
        loaded = candidate;
      }
      if (!loaded) continue;
      if (rng.next() < 0.5 && loaded.grid.network) {
        const hit = loaded.grid.network.nearest(0, 0, 3000, RouteKind.TRAIL);
        if (hit) {
          lkp = loaded.grid.projection.toLngLat(hit.x, hit.y);
          loaded = await provider.load(lkp, radius);
          onTrail = true;
        }
      }
      const travelBearingDeg = rng.next() * 360;
      // A direction marker 1 km along the bearing.
      const direction = loaded.grid.projection.toLngLat(
        Math.sin((travelBearingDeg * Math.PI) / 180) * 1000,
        Math.cos((travelBearingDeg * Math.PI) / 180) * 1000,
      );

      for (const behavior of usable) {
        const lpbDispersionDeg = getDispersionAngles(behavior.hierarchy);
        const out = simulateOnTerrain(loaded.grid, {
          ipp: lkp,
          direction,
          behavior: { hierarchy: behavior.hierarchy, distances: behavior.distances, dispersionAngles: lpbDispersionDeg },
          agents,
          seed: seed + runs.length,
          trackCount: 0,
          walkTrails,
          profile: profileOverrides,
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
          warnings: loaded.warnings,
        };
        runs.push(run);
        console.log(
          `${region.name.padEnd(30)} ${behavior.hierarchy.join('/').padEnd(26)} ${onTrail ? 'trail' : 'open '}` +
          ` dist×[${run.distanceRatio.map(v => (v == null ? '  - ' : v.toFixed(2))).join(' ')}]` +
          ` disp°[${run.dispersionDiffDeg.map(v => v.toFixed(0).padStart(4)).join(' ')}]`,
        );
      }
    }
  }

  const summary = summarize(runs, { walkTrails, profileOverrides: profileOverrides ?? null, pointsPerRegion, seed, agents });
  console.log(JSON.stringify(summary, null, 1));
  const outDir = path.resolve(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `calibration-${Date.now()}.json`), JSON.stringify({ summary, runs }, null, 1));
}, 2 * 60 * 60 * 1000);

/** Whether open water is within two cells of the IPP. */
function nearWater(grid: Awaited<ReturnType<MapboxTerrainProvider['load']>>['grid']) {
  const step = grid.cellSize;
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if (grid.landAt(dx * step, dy * step) === Land.WATER) return true;
    }
  }
  return false;
}

function round(v: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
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
