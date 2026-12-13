/**
 * Scores the movement simulation against every incident in
 * src/data/incidents.json, in the spirit of Twardy et al.'s MapScore: run the
 * simulation from the incident's last known point with its behavior profile,
 * then see how highly the probability map ranks the place the subject was
 * found.
 *
 *  - massAbove: share of simulated probability in cells denser than the find
 *    (0 = the find is in the densest cell; lower is better).
 *  - areaAboveKm2: area of those cells, i.e. how much ground a search taken in
 *    density order covers before reaching the find (lower is better).
 *
 * The find cell takes the highest density within the find's stated
 * uncertainty radius (capped at 500 m). Needs network access to Mapbox and
 * takes several minutes; it is not part of `npm test`.
 *
 * The incident records are few, and many coordinates are estimated from news
 * reports, so treat this as a sanity check, not something to fit to. The
 * calibration backtest (calibration.bench.test.ts) is the main check.
 *
 *   npm run benchmark -- incidents
 *   BENCH_WALK_TRAILS=1 npm run benchmark -- incidents
 *   BENCH_PROFILE='{"trail":{"departPerKm":0.3}}' BENCH_WALK_TRAILS=1 npm run benchmark -- incidents
 *
 * Run one benchmark at a time: parallel runs can be rate-limited by Mapbox,
 * and missing tiles silently change the result.
 */
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import config from '../../src/config/env';
import incidents from '../../src/data/incidents.json';
import type { Incident } from '../../src/services/incidents/Incident';
import { getBehaviorHierarchy } from '../../src/services/incidents/Incident';
import MapboxTerrainProvider from '../../src/services/simulation/MapboxTerrainProvider';
import { getDispersionAngles } from '../../src/services/simulation/dispersion';
import { requiredRadius, simulateOnTerrain } from '../../src/services/simulation/simulate';
import BehaviorProfiles from '../../src/services/statistics/StatisticalBehaviorProfiles';
import { decodePng } from './png';

interface Row {
  id: string;
  profile?: string;
  massAbove?: number;
  areaAboveKm2?: number;
  findDistanceKm?: number;
  startedOnTrail?: number;
  endedOnTrail?: number;
  warnings?: string[];
  skipped?: string;
}

it('scores the simulation against the incident database', async () => {
  const walkTrails = process.env.BENCH_WALK_TRAILS === '1';
  const planRoutes = process.env.BENCH_PLAN_ROUTES !== '0';
  const profile = process.env.BENCH_PROFILE ? JSON.parse(process.env.BENCH_PROFILE) : undefined;
  const provider = new MapboxTerrainProvider({
    accessToken: process.env.MAPBOX_ACCESS_TOKEN || config.mapboxPublicKey,
    decodeImage: async blob => decodePng(Buffer.from(await blob.arrayBuffer())),
  });
  const behaviors = new BehaviorProfiles();
  const rows: Row[] = [];

  for (const incident of incidents as unknown as Incident[]) {
    const behavior = behaviors.getClosestBehaviorByHierarchy(getBehaviorHierarchy(incident));
    if (!behavior.distances?.[3]) {
      rows.push({ id: incident.id, skipped: 'profile has no distance statistics' });
      continue;
    }
    const ipp = { lng: incident.lkp.lng, lat: incident.lkp.lat };
    const { grid, warnings } = await provider.load(ipp, requiredRadius(behavior.distances));
    const out = simulateOnTerrain(grid, {
      ipp,
      behavior: {
        hierarchy: behavior.hierarchy,
        distances: behavior.distances,
        dispersionAngles: getDispersionAngles(behavior.hierarchy),
      },
      agents: 5000,
      seed: 1,
      trackCount: 0,
      walkTrails,
      planRoutes,
      profile,
    });
    const [fx, fy] = grid.projection.toLocal(incident.found.lng, incident.found.lat);
    if (grid.indexAt(fx, fy) < 0) {
      rows.push({ id: incident.id, skipped: 'find outside the simulated area' });
      continue;
    }
    const r = Math.max(grid.cellSize * 0.5, Math.min(incident.found.uncertaintyM ?? 0, 500));
    let findDensity = 0;
    for (let dx = -r; dx <= r; dx += grid.cellSize / 2) {
      for (let dy = -r; dy <= r; dy += grid.cellSize / 2) {
        if (dx * dx + dy * dy > r * r) continue;
        const i = grid.indexAt(fx + dx, fy + dy);
        if (i >= 0) findDensity = Math.max(findDensity, out.density[i]);
      }
    }
    let mass = 0;
    let cells = 0;
    for (const v of out.density) {
      if (v > findDensity) {
        mass += v;
        cells++;
      }
    }
    const row: Row = {
      id: incident.id,
      profile: behavior.hierarchy.join('/'),
      massAbove: Number(mass.toFixed(3)),
      areaAboveKm2: Number((cells * (grid.cellSize / 1000) ** 2).toFixed(1)),
      findDistanceKm: Number((Math.hypot(fx, fy) / 1000).toFixed(1)),
      startedOnTrail: out.stats.trail.startedOnRoute,
      endedOnTrail: out.stats.trail.endedOnRoute,
      warnings,
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  }

  const scored = rows.filter(r => !r.skipped);
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = {
    walkTrails,
    planRoutes,
    profile: profile ?? null,
    incidents: scored.length,
    meanMassAbove: Number((scored.reduce((s, r) => s + r.massAbove!, 0) / scored.length).toFixed(3)),
    medianMassAbove: median(scored.map(r => r.massAbove!)),
    medianAreaAboveKm2: median(scored.map(r => r.areaAboveKm2!)),
  };
  console.log(JSON.stringify(summary));
  const outDir = path.resolve(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `incidents-${Date.now()}.json`), JSON.stringify({ summary, rows }, null, 1));
}, 60 * 60 * 1000);
