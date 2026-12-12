// @vitest-environment node
import TerrainGrid, { Land } from '../../src/services/simulation/TerrainGrid';
import TrailNetwork, { RouteKind, type RouteLine } from '../../src/services/simulation/TrailNetwork';
import { compactLines, decodeTerrain, encodeTerrain, networkSummary } from './terrainStore';

function lengthOf(lines: RouteLine[]) {
  return lines.reduce((s, l) => s + l.points.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - l.points[i][0], p[1] - l.points[i][1]), 0), 0);
}

/** A wiggly trail cut into tile-sized pieces, a crossing road, and a spur. */
function sampleLines(): RouteLine[] {
  const trail: [number, number][] = [];
  for (let x = -2000; x <= 2000; x += 5) trail.push([x, 30 * Math.sin(x / 200) + 0.3 * Math.sin(x)]);
  const pieces: RouteLine[] = [];
  for (let start = 0; start < trail.length - 1; start += 100) {
    pieces.push({ points: trail.slice(start, start + 101), kind: RouteKind.TRAIL, name: 'Ridge Trail' });
  }
  const crossing: [number, number] = trail[400];
  return [
    ...pieces,
    { points: [[crossing[0], -1500], [crossing[0], crossing[1]], [crossing[0], 1500]], kind: RouteKind.ROAD },
    { points: [trail[200], [trail[200][0] + 10, 400]], kind: RouteKind.TRAIL },
  ];
}

describe('terrain snapshots', () => {
  it('round-trips a grid with elevation, land and a trail network', () => {
    const grid = TerrainGrid.around({ lng: -71.3, lat: 44.27 }, 2500);
    grid.fillElevation((x, y) => 500 + x * 0.1 - y * 0.05 + Math.sin(x / 300) * 40);
    const lines = sampleLines();
    for (const l of lines) grid.paintLine(l.points, l.kind === RouteKind.TRAIL ? Land.TRAIL : Land.ROAD);
    grid.paintPolygon([[[-800, -800], [-600, -800], [-600, -600], [-800, -600]]], Land.WATER);
    grid.routeLines = lines;
    grid.network = TrailNetwork.fromLines(lines, { minX: -2500, minY: -2500, maxX: 2500, maxY: 2500 });

    const back = decodeTerrain(encodeTerrain(grid));
    expect(back.spec).toEqual(grid.spec);
    expect([...back.land]).toEqual([...grid.land]);
    let worst = 0;
    for (let i = 0; i < grid.elevation.length; i++) worst = Math.max(worst, Math.abs(back.elevation[i] - grid.elevation[i]));
    expect(worst).toBeLessThanOrEqual(0.05 + 1e-6);

    const before = networkSummary(grid.network);
    const after = networkSummary(back.network);
    expect(after.junctions).toBe(before.junctions);
    expect(after.deadEnds).toBe(before.deadEnds);
    expect(after.trailM).toBeCloseTo(before.trailM, -1);
    expect(back.network!.coverage).toEqual(grid.network.coverage);
    expect(back.routeLines!.some(l => l.name === 'Ridge Trail')).toBe(true);
  });

  it('joins tile pieces and drops vertices that barely move the line', () => {
    const lines = sampleLines();
    const compact = compactLines(lines);
    // The ten trail pieces become one line; the road and spur stay.
    expect(compact.filter(l => l.name === 'Ridge Trail')).toHaveLength(1);
    expect(compact).toHaveLength(3);
    const before = lines.reduce((n, l) => n + l.points.length, 0);
    const after = compact.reduce((n, l) => n + l.points.length, 0);
    expect(after).toBeLessThan(before / 2);
    expect(lengthOf(compact)).toBeGreaterThan(lengthOf(lines) * 0.995);
    // Junction vertices are kept: the road's crossing point and the spur's start.
    const trail = compact.find(l => l.name === 'Ridge Trail')!;
    for (const v of [lines[lines.length - 2].points[1], lines[lines.length - 1].points[0]]) {
      expect(trail.points.some(p => Math.hypot(p[0] - v[0], p[1] - v[1]) < 0.01)).toBe(true);
    }
  });
});
