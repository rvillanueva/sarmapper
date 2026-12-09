import { describe, expect, it } from 'vitest';
import { chaikin, simplify, traceLabels, traceLevels } from './contours';

function blob(width: number, height: number, cx: number, cy: number, sigma: number) {
  const d = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Cell centres sit at .5 in grid coordinates.
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      d[y * width + x] = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
    }
  }
  return d;
}

function centroid(ring: [number, number][]) {
  const pts = ring.slice(0, -1);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

describe('contours', () => {
  it('traces nested containment rings centred on the peak, in grid coordinates', () => {
    const d = blob(60, 40, 20, 15, 4);
    const [inner, outer] = traceLevels(d, 60, 40, [0.5, 0.1]);
    expect(inner).toHaveLength(1);
    expect(outer).toHaveLength(1);
    const [cx, cy] = centroid(inner[0][0]);
    expect(cx).toBeCloseTo(20, 0);
    expect(cy).toBeCloseTo(15, 0);
    // Rings are closed.
    const ring = outer[0][0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    // The lower threshold encloses more ground.
    const spanX = (r: [number, number][]) => Math.max(...r.map(p => p[0])) - Math.min(...r.map(p => p[0]));
    expect(spanX(outer[0][0])).toBeGreaterThan(spanX(inner[0][0]));
  });

  it('drops speckle islands smaller than the minimum area', () => {
    const d = blob(60, 40, 20, 15, 4);
    d[35 * 60 + 55] = 1; // a single isolated hot cell
    const [level] = traceLevels(d, 60, 40, [0.5], { minArea: 6 });
    expect(level).toHaveLength(1);
  });

  it('drops islands holding little probability', () => {
    const d = blob(60, 40, 20, 15, 4);
    // A broad but very faint second bump far away.
    const faint = blob(60, 40, 50, 30, 3);
    for (let i = 0; i < d.length; i++) d[i] += faint[i] * 0.06;
    const [all] = traceLevels(d, 60, 40, [0.02], { minArea: 1 });
    const [kept] = traceLevels(d, 60, 40, [0.02], { minArea: 1, minMass: 0.1 });
    expect(all).toHaveLength(2);
    expect(kept).toHaveLength(1);
  });

  it('outlines labelled regions smoothly', () => {
    const w = 30;
    const labels = new Int32Array(w * w).fill(-1);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) labels[y * w + x] = 0;
    const [region] = traceLabels(labels, w, w, 1);
    expect(region).toHaveLength(1);
    const [cx, cy] = centroid(region[0][0]);
    expect(cx).toBeCloseTo(10, 0);
    expect(cy).toBeCloseTo(10, 0);
  });

  it('smooths and simplifies closed rings', () => {
    const square: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
    const smooth = chaikin(square, 2);
    expect(smooth.length).toBeGreaterThan(square.length);
    expect(smooth[0]).toEqual(smooth[smooth.length - 1]);
    // A square with near-collinear points along its edges.
    const noisy: [number, number][] = [
      [0, 0], [1, 0.01], [2, 0], [3, 0.01], [4, 0], [4, 2], [4, 4], [2, 4.01], [0, 4], [0, 2], [0, 0],
    ];
    const simple = simplify(noisy, 0.1);
    expect(simple).toEqual([[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]);
  });
});
