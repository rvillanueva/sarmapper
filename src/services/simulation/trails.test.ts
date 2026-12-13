import { describe, expect, it } from 'vitest';
import TerrainGrid, { Land } from './TerrainGrid';
import TrailNetwork, { RouteKind, clipPolyline, type RouteLine } from './TrailNetwork';
import { runSimulation } from './engine';
import { MOVEMENT_PROFILES, type MovementProfile, type TrailBehavior } from './strategies';
import { requiredRadius, simulateOnTerrain } from './simulate';

const ORIGIN = { lng: -119.35, lat: 37.77 };
const DISTANCES = [1.0, 2.0, 3.5, 6.0];

const trailLine = (points: [number, number][], name?: string): RouteLine => ({ points, kind: RouteKind.TRAIL, name });

/** Flat grid with the given trails painted and built into a network. */
function gridWithTrails(lines: RouteLine[], elevation?: (x: number, y: number) => number) {
  const grid = TerrainGrid.around(ORIGIN, requiredRadius(DISTANCES), 240);
  if (elevation) grid.fillElevation(elevation);
  for (const l of lines) grid.paintLine(l.points, Land.TRAIL);
  grid.network = TrailNetwork.fromLines(lines);
  grid.network.setElevation((x, y) => grid.elevationAt(x, y));
  grid.computeDistanceFields();
  return grid;
}

function profile(trail: Partial<TrailBehavior> = {}, overrides: Partial<MovementProfile> = {}): MovementProfile {
  const base = MOVEMENT_PROFILES.hiker;
  return { ...base, ...overrides, trail: { ...base.trail, start: 1, ...trail } };
}

const STAY_ON: Partial<TrailBehavior> = { departPerKm: 0, departAtJunction: 0, departAtHighPoint: 0, departAtDeadEnd: 0 };

describe('TrailNetwork', () => {
  it('joins lines split across tiles and finds junctions', () => {
    const net = TrailNetwork.fromLines([
      // One trail split in two at x = 0 (tile boundary, 1 m apart).
      trailLine([[-1000, 0], [-500, 0], [0, 0]]),
      trailLine([[1, 0.5], [500, 0], [1000, 0]]),
      // A spur leaving at x = 500.
      trailLine([[500, 0], [500, 800]]),
    ]);
    const junctions = Array.from({ length: net.nodeCount }, (_, i) => i).filter(i => net.isJunction(i));
    expect(junctions).toHaveLength(1);
    expect(net.nodeX[junctions[0]]).toBeCloseTo(500);
    // West run to the junction, east run beyond it, and the spur.
    expect(net.segments).toHaveLength(3);
    expect(net.segments.reduce((s, seg) => s + seg.lengthM, 0)).toBeCloseTo(2800, -1);
  });

  it('splits long runs into search-sized segments', () => {
    const net = TrailNetwork.fromLines([trailLine([[0, 0], [1000, 0], [2000, 0], [3000, 0], [4000, 0]])]);
    expect(net.segments.length).toBeGreaterThanOrEqual(2);
    for (const seg of net.segments) expect(seg.lengthM).toBeLessThanOrEqual(2000);
  });

  it('finds the nearest point on the network', () => {
    const net = TrailNetwork.fromLines([trailLine([[0, -500], [0, 500]])]);
    const hit = net.nearest(40, 100, 100)!;
    expect(hit.distance).toBeCloseTo(40);
    expect(hit.y).toBeCloseTo(100);
    expect(net.nearest(400, 0, 100)).toBeNull();
  });

  it('marks summits as high points', () => {
    const net = TrailNetwork.fromLines([trailLine([[-1500, 0], [-750, 0], [0, 0], [750, 0], [1500, 0]])]);
    net.setElevation((x, y) => 2000 - 0.3 * Math.hypot(x, y));
    const summit = net.nodeX.findIndex(x => x === 0);
    expect(net.highPoint[summit]).toBe(1);
    expect(Array.from(net.highPoint).reduce((s, v) => s + v, 0)).toBe(1);
  });

  it('looks down a branch past bends to the next junction', () => {
    const net = TrailNetwork.fromLines([
      trailLine([[0, 0], [0, 100]]),
      trailLine([[0, 100], [100, 100], [100, 200], [100, 300]]),
      trailLine([[0, 100], [-100, 100]]),
    ]);
    const junction = net.nodeX.findIndex((x, i) => x === 0 && net.nodeY[i] === 100);
    const east = net.adjacency[junction].find(e => net.nodeX[net.other(e, junction)] === 100)!;
    const full = net.lookahead(junction, east, 1000);
    expect(net.nodeX[full.node]).toBe(100);
    expect(net.nodeY[full.node]).toBe(300);
    expect(full.lengthM).toBeCloseTo(300);
    const short = net.lookahead(junction, east, 150);
    expect(net.nodeY[short.node]).toBe(200);
  });

  it('finds shortest routes along the network', () => {
    // A loop: the short way round is 2 km, the long way 4 km.
    const net = TrailNetwork.fromLines([
      trailLine([[0, 0], [0, 1000], [1000, 1000]]),
      trailLine([[0, 0], [0, -1000], [2000, -1000], [2000, 1000], [1000, 1000]]),
    ]);
    const start = net.nearest(0, 0, 10)!;
    const { distance, via } = net.shortestPaths(start, 10000);
    const target = net.nodeX.findIndex((x, i) => x === 1000 && net.nodeY[i] === 1000);
    expect(distance[target]).toBeCloseTo(2000);
    const from = net.other(via[target], target);
    expect(net.nodeX[from]).toBe(0);
    expect(net.nodeY[from]).toBe(1000);
    expect(net.shortestPaths(start, 1500).distance[target]).toBe(Infinity);
  });
});

describe('clipPolyline', () => {
  it('keeps only the part inside the box', () => {
    const parts = clipPolyline([[-10, 5], [20, 5]], 0, 0, 10, 10);
    expect(parts).toEqual([[[0, 5], [10, 5]]]);
  });

  it('splits a line that leaves and re-enters', () => {
    const parts = clipPolyline([[2, 2], [2, 20], [8, 20], [8, 2]], 0, 0, 10, 10);
    expect(parts).toHaveLength(2);
  });
});

describe('trail behavior', () => {
  // A north–south trail through the IPP.
  const straight = () => gridWithTrails([trailLine([[0, -9000], [0, 9000]])]);

  it('keeps subjects who never leave the trail on it', () => {
    const grid = straight();
    const result = runSimulation(grid, { agents: 400, seed: 1, distancesKm: DISTANCES, walkTrails: true, profile: profile(STAY_ON) });
    expect(result.stats.trail.startedOnRoute).toBe(400);
    expect(result.stats.trail.leftRoute).toBe(0);
    expect(result.stats.trail.endedOnRoute).toBe(400);
    const total = Array.from(result.segmentDensity!).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1, 5);
    // Distances still follow the LPB quantiles along the trail.
    expect(result.stats.distanceQuantilesKm[1]).toBeCloseTo(2, 0);
  });

  it('stays off the network unless asked to walk it', () => {
    const grid = straight();
    const result = runSimulation(grid, { agents: 200, seed: 1, distancesKm: DISTANCES, profile: profile() });
    expect(result.stats.trail.startedOnRoute).toBe(0);
    expect(result.stats.trail.networkNearIpp).toBe(false);
    // Trail segments are still ranked from where agents ended.
    expect(result.segmentDensity!.reduce((sum, v) => sum + v, 0)).toBeGreaterThan(0);
  });

  it('starts only the profile share of subjects on the trail', () => {
    const grid = straight();
    const result = runSimulation(grid, {
      agents: 1000, seed: 2, distancesKm: DISTANCES, walkTrails: true, profile: profile({ ...STAY_ON, start: 0.3 }),
    });
    expect(result.stats.trail.startedOnRoute / 1000).toBeCloseTo(0.3, 1);
  });

  it('ignores a network that is far from the IPP', () => {
    const grid = gridWithTrails([trailLine([[3000, -9000], [3000, 9000]])]);
    const result = runSimulation(grid, { agents: 200, seed: 3, distancesKm: DISTANCES, walkTrails: true, profile: profile() });
    expect(result.stats.trail.networkNearIpp).toBe(false);
    expect(result.stats.trail.startedOnRoute).toBe(0);
  });

  it('leaves the trail at a steady rate per km walked', () => {
    const grid = straight();
    const result = runSimulation(grid, {
      agents: 800, seed: 4, distancesKm: DISTANCES, walkTrails: true, profile: profile({ ...STAY_ON, departPerKm: 0.5 }),
    });
    const left = result.stats.trail.leftRoute / 800;
    // About 1 - e^(-0.5 × median 2 km) ≈ 0.6 of subjects leave.
    expect(left).toBeGreaterThan(0.4);
    expect(left).toBeLessThan(0.8);
    expect(result.stats.trail.departures.enRoute).toBe(result.stats.trail.leftRoute);
  });

  it('leaves at junctions', () => {
    // Trail runs north from the IPP and forks 300 m out.
    const grid = gridWithTrails([
      trailLine([[0, 0], [0, 300]]),
      trailLine([[0, 300], [-3000, 9000]]),
      trailLine([[0, 300], [3000, 9000]]),
    ]);
    const result = runSimulation(grid, {
      agents: 400, seed: 5, distancesKm: DISTANCES, walkTrails: true, travelBearingDeg: 0, dispersionDeg: [5, 10, 20, 40],
      profile: profile({ ...STAY_ON, departAtJunction: 1 }),
    });
    expect(result.stats.trail.departures.junction).toBeGreaterThan(300);
    expect(result.stats.trail.departures.enRoute).toBe(0);
  });

  it('chooses branches toward the intended direction', () => {
    const grid = gridWithTrails([
      trailLine([[0, 0], [0, 300]]),
      trailLine([[0, 300], [-6000, 6000]]),
      trailLine([[0, 300], [6000, 6000]]),
    ]);
    const result = runSimulation(grid, {
      agents: 600, seed: 6, distancesKm: DISTANCES, walkTrails: true, travelBearingDeg: 45, dispersionDeg: [5, 10, 20, 40],
      profile: profile(STAY_ON),
    });
    let east = 0;
    for (let i = 0; i < result.finalDensity.length; i++) {
      if (i % result.width > result.width / 2) east += result.finalDensity[i];
    }
    expect(east).toBeGreaterThan(0.75);
  });

  it('follows a planned route to where it is going', () => {
    // At a junction 300 m north, one branch sets off north-west but bends
    // away west; the other sets off east and then runs north. Route
    // travelers heading north take the second; junction-by-junction
    // walkers mostly take the first.
    const grid = gridWithTrails([
      trailLine([[0, 0], [0, 300]]),
      trailLine([[0, 300], [-300, 700], [-9000, 900]]),
      trailLine([[0, 300], [400, 300], [400, 9000]]),
    ]);
    const params = {
      agents: 600, seed: 10, distancesKm: DISTANCES, walkTrails: true, travelBearingDeg: 0, dispersionDeg: [2, 4, 6, 10],
      profile: profile({ ...STAY_ON, wrongTurn: 0 }, { strategies: { route: 1 } }),
    };
    // Share found out along the west branch.
    const westShare = (r: ReturnType<typeof runSimulation>) => {
      let west = 0;
      for (let i = 0; i < r.finalDensity.length; i++) {
        const [cx] = grid.cellCenter(i % r.width, Math.floor(i / r.width));
        if (cx < -200) west += r.finalDensity[i];
      }
      return west;
    };
    const planned = westShare(runSimulation(grid, params));
    const local = westShare(runSimulation(grid, { ...params, planRoutes: false }));
    expect(planned).toBeLessThan(0.1);
    expect(local).toBeGreaterThan(0.5);
  });

  it('heads for a nearby summit when view enhancing', () => {
    // A summit 1.5 km west on the trail; the trail also runs east, downhill.
    const grid = gridWithTrails(
      [trailLine([[-9000, 0], [-3000, 0], [-1500, 0], [0, 0], [3000, 0], [9000, 0]])],
      (x, y) => 2000 - 0.2 * Math.hypot(x + 1500, y),
    );
    const result = runSimulation(grid, {
      agents: 400, seed: 11, distancesKm: DISTANCES, walkTrails: true,
      profile: profile({ ...STAY_ON, wrongTurn: 0 }, { strategies: { viewEnhancing: 1 } }),
    });
    let west = 0;
    for (let i = 0; i < result.finalDensity.length; i++) {
      const [cx] = grid.cellCenter(i % result.width, Math.floor(i / result.width));
      if (cx < 0) west += result.finalDensity[i];
    }
    expect(west).toBeGreaterThan(0.8);
  });

  it('descends the far side of a summit', () => {
    // A trail over a summit 1 km north of the IPP.
    const grid = gridWithTrails(
      [trailLine([[0, -9000], [0, 0], [0, 500], [0, 1000], [0, 1500], [0, 9000]])],
      (x, y) => 2000 - 0.25 * Math.hypot(x, y - 1000),
    );
    const result = runSimulation(grid, {
      agents: 600, seed: 7, distancesKm: DISTANCES, walkTrails: true, travelBearingDeg: 0, dispersionDeg: [5, 10, 20, 40],
      profile: profile({ ...STAY_ON, departAtHighPoint: 1 }),
    });
    expect(result.stats.trail.departures.highPoint).toBeGreaterThan(200);
    // Off-trail subjects are found mostly beyond and below the summit.
    let beyond = 0;
    let offTrail = 0;
    for (let i = 0; i < result.finalDensity.length; i++) {
      const row = Math.floor(i / result.width);
      const col = i % result.width;
      const [cx, cy] = grid.cellCenter(col, row);
      if (Math.abs(cx) < 100) continue;
      offTrail += result.finalDensity[i];
      if (cy > 1000) beyond += result.finalDensity[i];
    }
    expect(beyond / offTrail).toBeGreaterThan(0.5);
  });

  it('turns back at a dead end unless it continues cross-country', () => {
    const lines = [trailLine([[0, -200], [0, 800]])];
    const back = runSimulation(gridWithTrails(lines), {
      agents: 300, seed: 8, distancesKm: DISTANCES, walkTrails: true, profile: profile({ ...STAY_ON }),
    });
    expect(back.stats.trail.leftRoute).toBe(0);
    const on = runSimulation(gridWithTrails(lines), {
      agents: 300, seed: 8, distancesKm: DISTANCES, walkTrails: true, profile: profile({ ...STAY_ON, departAtDeadEnd: 1 }),
    });
    // Route travelers make for the far end, so some reach their distance first.
    expect(on.stats.trail.departures.deadEnd).toBeGreaterThan(200);
  });
});

describe('falls', () => {
  // A cliff band 1 km east of the IPP: the ground drops 300 m over 200 m.
  const cliff = (x: number) => (x < 1000 ? 1500 : x > 1200 ? 1200 : 1500 - (x - 1000) * 1.5);

  it('can end subjects at the foot of steep ground', () => {
    const grid = TerrainGrid.around(ORIGIN, requiredRadius(DISTANCES), 240);
    grid.fillElevation(x => cliff(x));
    grid.computeDistanceFields();
    const base = { ...MOVEMENT_PROFILES.default, strategies: { direction: 1 }, maxGrade: 0.8 };
    const params = { agents: 600, seed: 9, distancesKm: DISTANCES, walkTrails: true, travelBearingDeg: 90, dispersionDeg: [5, 10, 20, 40] };
    const falls = runSimulation(grid, { ...params, profile: { ...base, fallChance: 1 } });
    expect(falls.stats.stopReasons.fall).toBeGreaterThan(0);
    // Fallen subjects slide to the foot of the cliff rather than stopping on its face.
    let onFace = 0;
    let atFoot = 0;
    for (let i = 0; i < falls.finalDensity.length; i++) {
      const [cx] = grid.cellCenter(i % falls.width, Math.floor(i / falls.width));
      if (cx > 1050 && cx < 1150) onFace += falls.finalDensity[i];
      if (cx >= 1150 && cx < 1400) atFoot += falls.finalDensity[i];
    }
    expect(atFoot).toBeGreaterThan(onFace);
    const none = runSimulation(grid, { ...params, profile: { ...base, fallChance: 0 } });
    expect(none.stats.stopReasons.fall).toBe(0);
  });
});

describe('simulateOnTerrain with trails', () => {
  it('ranks trail segments for hasty search', () => {
    const grid = gridWithTrails([
      trailLine([[0, -9000], [0, 0]], 'South Trail'),
      trailLine([[0, 0], [0, 9000]], 'North Trail'),
      trailLine([[0, 0], [9000, 0]], 'East Trail'),
    ]);
    const out = simulateOnTerrain(grid, {
      ipp: ORIGIN,
      direction: { lng: ORIGIN.lng, lat: ORIGIN.lat + 0.05 },
      behavior: { hierarchy: ['hiker'], distances: DISTANCES, dispersionAngles: [5, 10, 20, 40] },
      agents: 1000,
      seed: 1,
      trackCount: 0,
      walkTrails: true,
      profile: { trail: { start: 1, departPerKm: 0.05 } },
    });
    expect(out.trailSegments.length).toBeGreaterThan(0);
    expect(out.trailSegments[0].rank).toBe(1);
    expect(out.trailSegments[0].name).toBe('North Trail');
    expect(out.trailSegments[0].lat).toBeGreaterThan(ORIGIN.lat);
    for (let i = 1; i < out.trailSegments.length; i++) {
      expect(out.trailSegments[i].probability).toBeLessThanOrEqual(out.trailSegments[i - 1].probability);
    }
    expect(out.stats.trail.startedOnRoute).toBe(1000);
  });
});
