import { describe, expect, it } from 'vitest';
import TrailNetwork, { RouteKind, type RouteLine } from './TrailNetwork';
import { assignmentHours, planAssignments } from './assignments';

const trail = (points: [number, number][], name?: string): RouteLine => ({ points, kind: RouteKind.TRAIL, name });
const road = (points: [number, number][], name?: string): RouteLine => ({ points, kind: RouteKind.ROAD, name });

/** Density per segment from a function of the segment's midpoint. */
function densityBy(net: TrailNetwork, f: (x: number, y: number) => number) {
  return Float32Array.from(net.segments, seg => {
    const a = seg.nodes[0];
    const b = seg.nodes[seg.nodes.length - 1];
    return f((net.nodeX[a] + net.nodeX[b]) / 2, (net.nodeY[a] + net.nodeY[b]) / 2);
  });
}

describe('planAssignments', () => {
  it('sends the first team along the trail where most subjects ended', () => {
    const net = TrailNetwork.fromLines([
      trail([[0, 0], [0, 1000], [0, 2000], [0, 3000]], 'North Trail'),
      trail([[0, 0], [1000, 0], [2000, 0], [3000, 0]], 'East Trail'),
      trail([[0, 0], [0, -300]], 'Spur'),
    ]);
    const density = densityBy(net, (x, y) => (y > 0 ? 0.1 : x > 0 ? 0.03 : 0));
    const plan = planAssignments(net, density);
    expect(plan.length).toBeGreaterThanOrEqual(2);
    const [a1, a2] = plan;
    expect(a1.start).toBe('ipp');
    expect(a1.points[0]).toEqual([0, 0]);
    expect(a1.points[a1.points.length - 1][1]).toBeCloseTo(3000);
    expect(a1.probability).toBeGreaterThan(a2.probability);
    // The second team takes the other trail; nothing is swept twice.
    expect(a2.points[a2.points.length - 1][0]).toBeCloseTo(3000);
    expect(a1.segments.some(s => a2.segments.includes(s))).toBe(false);
    expect(a1.swept.some(s => a2.swept.includes(s))).toBe(false);
  });

  it('keeps routes within the length budget', () => {
    const net = TrailNetwork.fromLines([
      trail(Array.from({ length: 13 }, (_, i) => [0, i * 1000] as [number, number])),
    ]);
    const density = Float32Array.from(net.segments, () => 0.05);
    const plan = planAssignments(net, density, { maxLengthM: 4000 });
    // One team reaches 4 km up the trail; beyond that is out of reach on foot.
    expect(plan).toHaveLength(1);
    expect(plan[0].lengthM).toBeCloseTo(4000);
  });

  it('starts teams from a road when that is closer', () => {
    // The hot trail leaves a road 6 km east of the IPP; no trail links them.
    const net = TrailNetwork.fromLines([
      trail([[0, 0], [0, 800]], 'Spur'),
      road([[6000, -3000], [6000, 3000]], 'Forest Road'),
      trail([[6000, 0], [7000, 0], [8000, 0]], 'Ridge Trail'),
    ]);
    const density = densityBy(net, x => (x > 6000 ? 0.2 : 0));
    const [a1] = planAssignments(net, density);
    expect(a1.start).toBe('road');
    expect(a1.points[0][0]).toBeCloseTo(6000);
    expect(a1.lengthM).toBeCloseTo(2000, -1);
    expect(a1.probability).toBeCloseTo(0.2, 5);
  });

  it('ignores subjects on roads and stops when little is left', () => {
    const net = TrailNetwork.fromLines([
      road([[0, 0], [0, 3000]]),
      trail([[0, 3000], [1000, 3000]]),
    ]);
    const density = densityBy(net, (x, y) => (x === 0 && y > 0 ? 0.5 : 0.002));
    expect(planAssignments(net, density)).toEqual([]);
  });

  it('notes routes that finish on a road and times them one way', () => {
    const net = TrailNetwork.fromLines([
      road([[-500, -1000], [-500, 5000]]),
      trail([[-500, 0], [0, 0], [1000, 1000], [1000, 2000], [-500, 3000]], 'Loop Trail'),
    ]);
    const density = Float32Array.from(net.segments, s => (s.kind === RouteKind.TRAIL ? 0.05 : 0));
    const [a1] = planAssignments(net, density);
    expect(a1.endsAtRoad).toBe(true);
    expect(assignmentHours(a1)).toBeCloseTo(a1.lengthM / 1000 / 3, 5);
    expect(assignmentHours({ ...a1, endsAtRoad: false })).toBeCloseTo((2 * a1.lengthM) / 1000 / 3, 5);
  });

  it('adds ascent to the time estimate', () => {
    const net = TrailNetwork.fromLines([trail([[0, 0], [0, 1000], [0, 2000]])]);
    net.setElevation((_x, y) => 1000 + y * 0.3);
    const [a1] = planAssignments(net, Float32Array.from(net.segments, () => 0.1));
    expect(a1.climbM).toBeCloseTo(600, 0);
    expect(assignmentHours(a1)).toBeCloseTo((2 * 2) / 3 + 1, 2);
  });
});
