/**
 * Last known points for the calibration backtest: seeded samples across
 * representative backcountry, with the terrain around each one.
 *
 * Used live (fetching from Mapbox) and by the snapshot taker, which freezes
 * the same samples into a terrain generation.
 */
import config from '../../src/config/env';
import MapboxTerrainProvider from '../../src/services/simulation/MapboxTerrainProvider';
import Random from '../../src/services/simulation/random';
import TerrainGrid, { Land } from '../../src/services/simulation/TerrainGrid';
import { RouteKind } from '../../src/services/simulation/TrailNetwork';
import { requiredRadius } from '../../src/services/simulation/simulate';
import BehaviorProfiles from '../../src/services/statistics/StatisticalBehaviorProfiles';
import { decodePng } from './png';
import type { TerrainPoint } from './terrainStore';

export interface Region {
  name: string;
  environment: 'temperate' | 'dry';
  terrain: 'mtn' | 'flat';
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
}

/** Backcountry areas sampled for last known points. */
export const REGIONS: Region[] = [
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

export const DEFAULT_PROFILES = ['hiker', 'hunter', 'child4to6', 'dementia', 'despondent', 'angler'];

/** The LPB behaviour for a profile in a region, if it has distance data. */
export function regionBehaviors(region: Region, profiles: string[]) {
  const behaviors = new BehaviorProfiles();
  return profiles
    .map(p => behaviors.getClosestBehaviorByHierarchy([p, region.environment, region.terrain]))
    .filter(b => b.distances?.[3] > 0);
}

export function createProvider() {
  return new MapboxTerrainProvider({
    accessToken: process.env.MAPBOX_ACCESS_TOKEN || config.mapboxPublicKey,
    decodeImage: async blob => decodePng(Buffer.from(await blob.arrayBuffer())),
  });
}

export interface SampledPoint {
  point: TerrainPoint;
  grid: TerrainGrid;
}

/**
 * Sample `pointsPerRegion` points in every region, each with terrain out to
 * the largest radius the profiles need there. Points with open water next
 * to them are redrawn; half are moved onto the nearest trail within 3 km.
 * Same seed, same points (given the same map data).
 */
export async function* samplePoints(options: { seed: number; pointsPerRegion: number; profiles: string[] }) {
  const provider = createProvider();
  const rng = new Random(options.seed);
  for (const region of REGIONS) {
    const usable = regionBehaviors(region, options.profiles);
    if (!usable.length) continue;
    const radius = Math.max(...usable.map(b => requiredRadius(b.distances)));
    for (let k = 0; k < options.pointsPerRegion; k++) {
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
      const point: TerrainPoint = {
        id: `${slug(region.name)}-${k + 1}`,
        file: `${slug(region.name)}-${k + 1}.terrain.gz`,
        region: region.name,
        environment: region.environment,
        terrain: region.terrain,
        lkp: { lng: round(lkp.lng, 6), lat: round(lkp.lat, 6) },
        onTrail,
        travelBearingDeg: round(travelBearingDeg, 3),
        radiusM: Math.round(radius),
        warnings: loaded.warnings,
      };
      yield { point, grid: loaded.grid } as SampledPoint;
    }
  }
}

/** Whether open water is within two cells of the IPP. */
function nearWater(grid: TerrainGrid) {
  const step = grid.cellSize;
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if (grid.landAt(dx * step, dy * step) === Land.WATER) return true;
    }
  }
  return false;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function round(v: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
