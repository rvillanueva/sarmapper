import { describe, expect, it } from 'vitest';
import Random from './random';
import TerrainGrid, { Land } from './TerrainGrid';
import { runSimulation, sampleQuantiles, toblerFactor } from './engine';
import { MOVEMENT_PROFILES, type MovementProfile } from './strategies';
import { findHotspots } from './hotspots';
import { calibrateDispersion, requiredRadius, simulateOnTerrain, bearingDeg } from './simulate';

const ORIGIN = { lng: -119.35, lat: 37.77 };
const DISTANCES = [1.0, 2.0, 3.5, 6.0];

function flatGrid(distances = DISTANCES) {
  const grid = TerrainGrid.around(ORIGIN, requiredRadius(distances), 240);
  grid.computeDistanceFields();
  return grid;
}

function profile(overrides: Partial<MovementProfile> = {}): MovementProfile {
  return { ...MOVEMENT_PROFILES.default, ...overrides };
}

describe('Random', () => {
  it('is deterministic for a seed', () => {
    const a = new Random(42);
    const b = new Random(42);
    for (let i = 0; i < 10; i++) expect(a.next()).toBe(b.next());
  });

  it('produces uniform-ish values in [0, 1)', () => {
    const r = new Random(7);
    let sum = 0;
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });
});

describe('sampleQuantiles', () => {
  it('hits each quantile exactly', () => {
    expect(sampleQuantiles(0.25, DISTANCES, 8)).toBeCloseTo(1);
    expect(sampleQuantiles(0.5, DISTANCES, 8)).toBeCloseTo(2);
    expect(sampleQuantiles(0.75, DISTANCES, 8)).toBeCloseTo(3.5);
    expect(sampleQuantiles(0.95, DISTANCES, 8)).toBeCloseTo(6);
    expect(sampleQuantiles(1, DISTANCES, 8)).toBeCloseTo(8);
  });
});

describe('toblerFactor', () => {
  it('peaks on a gentle downhill and drops on steep ground', () => {
    expect(toblerFactor(-0.05)).toBeCloseTo(1);
    expect(toblerFactor(0.3)).toBeLessThan(toblerFactor(0));
    expect(toblerFactor(-0.3)).toBeLessThan(toblerFactor(0));
  });
});

describe('TerrainGrid', () => {
  it('maps local coordinates to cells and back', () => {
    const grid = TerrainGrid.around(ORIGIN, 1000, 100);
    const i = grid.indexAt(0, 0);
    expect(i).toBeGreaterThanOrEqual(0);
    const [x, y] = grid.cellCenter(i % grid.width, Math.floor(i / grid.width));
    expect(Math.abs(x)).toBeLessThanOrEqual(grid.cellSize);
    expect(Math.abs(y)).toBeLessThanOrEqual(grid.cellSize);
    expect(grid.indexAt(5000, 0)).toBe(-1);
  });

  it('computes distance fields that point toward the feature', () => {
    const grid = TerrainGrid.around(ORIGIN, 1000, 100);
    grid.paintLine([[300, -1000], [300, 1000]], Land.TRAIL);
    grid.computeDistanceFields();
    const [d, gx] = grid.sampleField(grid.trailDistance, 0, 0);
    expect(d).toBeGreaterThan(250);
    expect(d).toBeLessThan(350);
    expect(gx).toBeGreaterThan(0.9);
  });

  it('fills polygons', () => {
    const grid = TerrainGrid.around(ORIGIN, 1000, 100);
    grid.paintPolygon([[[100, 100], [500, 100], [500, 500], [100, 500]]], Land.WATER);
    expect(grid.landAt(300, 300)).toBe(Land.WATER);
    expect(grid.landAt(0, 0)).toBe(Land.OPEN);
  });
});

describe('runSimulation', () => {
  it('reproduces LPB distance quantiles on featureless terrain', () => {
    const grid = flatGrid();
    const result = runSimulation(grid, {
      agents: 3000,
      seed: 1,
      distancesKm: DISTANCES,
      profile: profile(),
    });
    const [q25, q50, q75, q95] = result.stats.distanceQuantilesKm;
    expect(q25).toBeCloseTo(1.0, 0);
    expect(q50).toBeCloseTo(2.0, 0);
    expect(q75).toBeCloseTo(3.5, 0);
    expect(Math.abs(q95 - 6.0)).toBeLessThan(0.6);
    const total = result.finalDensity.reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1, 3);
  });

  it('does not overshoot short distances on a coarse grid', () => {
    const short = [0.15, 0.3, 0.5, 1.0];
    // About 100 m cells: as large as the shortest quantile.
    const grid = TerrainGrid.around(ORIGIN, requiredRadius(short), 36);
    grid.computeDistanceFields();
    expect(grid.cellSize).toBeGreaterThan(90);
    const result = runSimulation(grid, { agents: 3000, seed: 4, distancesKm: short, profile: profile() });
    result.stats.distanceQuantilesKm.forEach((q, i) => expect(Math.abs(q / short[i] - 1)).toBeLessThan(0.1));
  });

  it('is reproducible for the same seed', () => {
    const grid = flatGrid();
    const params = { agents: 200, seed: 9, distancesKm: DISTANCES, profile: profile() };
    const a = runSimulation(grid, params);
    const b = runSimulation(grid, params);
    expect(Array.from(a.finalDensity)).toEqual(Array.from(b.finalDensity));
  });

  it('biases endpoints toward the direction of travel', () => {
    const grid = flatGrid();
    const result = runSimulation(grid, {
      agents: 1500,
      seed: 3,
      distancesKm: DISTANCES,
      dispersionDeg: [10, 30, 60, 120],
      travelBearingDeg: 90, // east
      profile: profile({ strategies: { direction: 1 } }),
    });
    let east = 0;
    let west = 0;
    for (let i = 0; i < result.finalDensity.length; i++) {
      const col = i % result.width;
      if (col > result.width / 2) east += result.finalDensity[i];
      else west += result.finalDensity[i];
    }
    expect(east).toBeGreaterThan(west * 3);
  });

  it('reproduces LPB dispersion angles on featureless terrain', () => {
    const grid = flatGrid();
    const dispersion = [10, 30, 60, 120];
    const result = runSimulation(grid, {
      agents: 3000,
      seed: 12,
      distancesKm: DISTANCES,
      dispersionDeg: dispersion,
      travelBearingDeg: 90,
      profile: profile({ strategies: { direction: 1 } }),
    });
    const q = result.stats.dispersionQuantilesDeg!;
    q.forEach((v, i) => expect(Math.abs(v - dispersion[i])).toBeLessThan(Math.max(6, dispersion[i] * 0.25)));
    expect(runSimulation(grid, { agents: 50, seed: 1, distancesKm: DISTANCES, profile: profile() }).stats.dispersionQuantilesDeg).toBeNull();
  });

  it('pulls route-travelers onto trails', () => {
    const grid = flatGrid();
    // A north–south trail 400 m east of the IPP.
    grid.paintLine([[400, -8000], [400, 8000]], Land.TRAIL);
    grid.computeDistanceFields();
    const params = { agents: 800, seed: 5, distancesKm: DISTANCES };
    const route = runSimulation(grid, { ...params, profile: profile({ strategies: { route: 1 }, senseRadius: 600 }) });
    const direction = runSimulation(grid, { ...params, profile: profile({ strategies: { direction: 1 }, senseRadius: 600 }) });

    const onTrailPath = (density: Float32Array) => {
      let s = 0;
      for (let i = 0; i < density.length; i++) if (grid.land[i] === Land.TRAIL) s += density[i];
      return s;
    };
    expect(onTrailPath(route.pathDensity)).toBeGreaterThan(onTrailPath(direction.pathDensity) * 2);
  });

  it('never ends an agent in open water', () => {
    const grid = flatGrid();
    // Lake covering the whole eastern half.
    grid.paintPolygon([[[200, -9000], [9000, -9000], [9000, 9000], [200, 9000]]], Land.WATER);
    grid.computeDistanceFields();
    const result = runSimulation(grid, { agents: 500, seed: 11, distancesKm: DISTANCES, profile: profile() });
    for (let i = 0; i < result.finalDensity.length; i++) {
      if (grid.land[i] === Land.WATER) expect(result.finalDensity[i]).toBe(0);
    }
  });

  it('sends downhill agents downhill', () => {
    const grid = flatGrid();
    // Ground drops 10 m per 100 m toward the south.
    grid.fillElevation((_x, y) => 1000 + y * 0.1);
    grid.computeDistanceFields();
    const result = runSimulation(grid, {
      agents: 800,
      seed: 2,
      distancesKm: DISTANCES,
      profile: profile({ strategies: { downhill: 1 } }),
    });
    let south = 0;
    for (let i = 0; i < result.finalDensity.length; i++) {
      if (Math.floor(i / result.width) > result.height / 2) south += result.finalDensity[i];
    }
    expect(south).toBeGreaterThan(0.75);
  });

  it('caps travel by time since last seen', () => {
    const grid = flatGrid();
    const result = runSimulation(grid, {
      agents: 500,
      seed: 4,
      distancesKm: DISTANCES,
      hoursElapsed: 1,
      profile: profile({ speedKmh: 3, movingFraction: 0.5 }),
    });
    // At most 1.5 km of walking in an hour at 50% moving.
    expect(result.stats.distanceQuantilesKm[3]).toBeLessThan(1.6);
    expect(result.stats.stopReasons.time).toBeGreaterThan(0);
  });
});

describe('findHotspots', () => {
  it('separates two clusters and assigns their probability', () => {
    const w = 60;
    const h = 60;
    const d = new Float32Array(w * h);
    const blob = (cx: number, cy: number, mass: number) => {
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) d[(cy + y) * w + cx + x] += mass / 49;
    };
    blob(15, 15, 0.7);
    blob(45, 45, 0.3);
    const { hotspots } = findHotspots(d, w, h, { sigma: 1.5, containment: 0.99 });
    expect(hotspots).toHaveLength(2);
    expect(hotspots[0].probability).toBeCloseTo(0.7, 1);
    expect(hotspots[1].probability).toBeCloseTo(0.3, 1);
    expect(Math.abs(hotspots[0].centroidCol - 15.5)).toBeLessThan(1.5);
  });
});

describe('simulateOnTerrain', () => {
  it('returns geographic hotspots and containment levels', () => {
    const grid = flatGrid();
    const out = simulateOnTerrain(grid, {
      ipp: ORIGIN,
      direction: { lng: ORIGIN.lng, lat: ORIGIN.lat + 0.05 },
      behavior: { hierarchy: ['hiker'], distances: DISTANCES, dispersionAngles: [10, 30, 60, 120] },
      agents: 1000,
      seed: 1,
      trackCount: 5,
    });
    expect(out.hotspots.length).toBeGreaterThan(0);
    expect(out.hotspots[0].lat).toBeGreaterThan(ORIGIN.lat); // travel was north
    expect(out.tracks).toHaveLength(5);
    expect(out.containment.thresholds[0]).toBeGreaterThan(out.containment.thresholds[3]);
    expect(out.grid.corners[0][1]).toBeGreaterThan(ORIGIN.lat);
    // Vector outlines for the map.
    expect(out.containmentPolygons.features.map(f => f.properties.level)).toEqual([50, 75, 95]);
    expect(out.hotspotPolygons.features.length).toBe(out.hotspots.length);
    const [lng, lat] = out.containmentPolygons.features[0].geometry.coordinates[0][0][0];
    expect(Math.abs(lng - ORIGIN.lng)).toBeLessThan(0.2);
    expect(Math.abs(lat - ORIGIN.lat)).toBeLessThan(0.2);
  });

  it('narrows starting headings so the final dispersion matches LPB', () => {
    const grid = flatGrid();
    // Random walkers drift off their intended heading, so end points
    // spread wider than the headings they started on.
    const lpb = [10, 30, 60, 120];
    const params = {
      agents: 3000,
      seed: 3,
      distancesKm: DISTANCES,
      dispersionDeg: lpb,
      travelBearingDeg: 90,
      profile: profile({ strategies: { random: 1 } }),
    };
    const raw = runSimulation(grid, params).stats.dispersionQuantilesDeg!;
    const input = calibrateDispersion(grid, params)!;
    const corrected = runSimulation(grid, { ...params, dispersionDeg: input }).stats.dispersionQuantilesDeg!;
    expect(raw[1] - lpb[1]).toBeGreaterThan(5);
    input.forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(lpb[i]);
      if (i > 0) expect(v).toBeGreaterThanOrEqual(input[i - 1]);
    });
    const error = (q: number[]) => q.reduce((sum, v, i) => sum + Math.abs(v - lpb[i]), 0);
    expect(error(corrected)).toBeLessThan(error(raw) * 0.6);
  });

  it('leaves dispersion alone without a direction of travel or when turned off', () => {
    const grid = flatGrid();
    const params = { agents: 200, seed: 1, distancesKm: DISTANCES, dispersionDeg: [10, 30, 60, 120], profile: profile() };
    expect(calibrateDispersion(grid, params)).toEqual([10, 30, 60, 120]);
    expect(calibrateDispersion(grid, { ...params, travelBearingDeg: 90 }, 0)).toEqual([10, 30, 60, 120]);
  });

  it('computes bearings', () => {
    expect(bearingDeg(ORIGIN, { lng: ORIGIN.lng + 0.01, lat: ORIGIN.lat })).toBeCloseTo(90, 0);
    expect(bearingDeg(ORIGIN, { lng: ORIGIN.lng, lat: ORIGIN.lat - 0.01 })).toBeCloseTo(180, 0);
  });
});

describe('getDispersionAngles', () => {
  it('uses the most specific matching record', async () => {
    const { getDispersionAngles } = await import('./dispersion');
    expect(getDispersionAngles(['hiker', 'temperate', 'mtn'])).toEqual([2, 23, 64, 132]);
    expect(getDispersionAngles(['angler', 'dry'])).toEqual([28, 50, 59, 111]);
  });

  it('falls back to all subjects', async () => {
    const { getDispersionAngles } = await import('./dispersion');
    expect(getDispersionAngles(['caver'])).toEqual([10, 30, 78, 144]);
    expect(getDispersionAngles(null)).toEqual([10, 30, 78, 144]);
  });
});
