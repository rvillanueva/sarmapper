/**
 * Turn a per-cell probability grid into ranked hotspots and containment
 * levels that search planners can act on.
 */

/** Separable Gaussian blur (sigma in cells). Returns a new array. */
export function gaussianBlur(src: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma <= 0) return src.slice();
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(radius * 2 + 1);
  let ksum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = v;
    ksum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= ksum;

  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.min(width - 1, Math.max(0, x + k));
        acc += src[row + xx] * kernel[k + radius];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = Math.min(height - 1, Math.max(0, y + k));
        acc += tmp[yy * width + x] * kernel[k + radius];
      }
      out[y * width + x] = acc;
    }
  }
  return out;
}

/**
 * Density thresholds such that the cells at or above each threshold hold
 * the given share of total probability (e.g. 0.5 → the "50% region").
 */
export function containmentThresholds(density: Float32Array, levels: number[]): number[] {
  const sorted = Array.from(density).filter(v => v > 0).sort((a, b) => b - a);
  const total = sorted.reduce((s, v) => s + v, 0);
  return levels.map(level => {
    let acc = 0;
    for (const v of sorted) {
      acc += v;
      if (acc >= level * total) return v;
    }
    return sorted.length ? sorted[sorted.length - 1] : 0;
  });
}

export interface Hotspot {
  rank: number;
  /** Peak cell (column, row). */
  col: number;
  row: number;
  /** Probability-weighted centroid in fractional grid coordinates. */
  centroidCol: number;
  centroidRow: number;
  /** Share of all simulated subjects in this hotspot's basin (POA). */
  probability: number;
  /** Area of the basin within the containment threshold, in cells. */
  cells: number;
  /** Peak density relative to the overall maximum (0..1). */
  relativePeak: number;
}

export interface HotspotOptions {
  /** Smoothing sigma in cells. */
  sigma?: number;
  /** Only cells inside this containment level take part (default 0.9). */
  containment?: number;
  /** Hotspots below this probability are merged into neighbours (default 1%). */
  minProbability?: number;
  maxHotspots?: number;
}

/**
 * Find hotspots by watershed segmentation of the smoothed density:
 * every cell inside the containment region climbs to its highest neighbour
 * until it reaches a local maximum, and the cells that reach the same
 * maximum form one basin. Each hotspot's probability is the share of all
 * agents in its basin, which is its probability of area (POA).
 */
export function findHotspots(
  density: Float32Array,
  width: number,
  height: number,
  options: HotspotOptions = {},
): { hotspots: Hotspot[]; smoothed: Float32Array; labels: Int32Array } {
  const sigma = options.sigma ?? 2;
  const containment = options.containment ?? 0.9;
  const minProbability = options.minProbability ?? 0.01;
  const maxHotspots = options.maxHotspots ?? 10;

  const smoothed = gaussianBlur(density, width, height, sigma);
  const [threshold] = containmentThresholds(smoothed, [containment]);
  const n = width * height;
  const labels = new Int32Array(n).fill(-1);
  const parent = new Int32Array(n).fill(-1);

  // Steepest-ascent pointer for each eligible cell.
  for (let i = 0; i < n; i++) {
    if (smoothed[i] < threshold || smoothed[i] <= 0) continue;
    const x = i % width;
    const y = (i - x) / width;
    let best = i;
    let bestV = smoothed[i];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const j = yy * width + xx;
        // Tie-break on index so plateaus resolve deterministically.
        if (smoothed[j] > bestV || (smoothed[j] === bestV && j > best)) {
          best = j;
          bestV = smoothed[j];
        }
      }
    }
    parent[i] = best;
  }

  // Resolve each eligible cell to its peak.
  const peakOf = new Int32Array(n).fill(-1);
  const resolve = (i: number): number => {
    const chain: number[] = [];
    let c = i;
    while (peakOf[c] < 0 && parent[c] !== c && parent[c] >= 0) {
      chain.push(c);
      c = parent[c];
    }
    const peak = peakOf[c] >= 0 ? peakOf[c] : c;
    peakOf[c] = peak;
    for (const v of chain) peakOf[v] = peak;
    return peak;
  };

  const basins = new Map<number, { prob: number; cells: number; sx: number; sy: number; members: number[] }>();
  for (let i = 0; i < n; i++) {
    if (parent[i] < 0) continue;
    const peak = resolve(i);
    let b = basins.get(peak);
    if (!b) {
      b = { prob: 0, cells: 0, sx: 0, sy: 0, members: [] };
      basins.set(peak, b);
    }
    const x = i % width;
    const y = (i - x) / width;
    // Use raw (unsmoothed) probability so POAs add up to the containment level.
    b.prob += density[i];
    b.cells += 1;
    b.sx += (x + 0.5) * smoothed[i];
    b.sy += (y + 0.5) * smoothed[i];
    b.members.push(i);
  }

  // Merge minor basins into the neighbouring basin they touch most.
  const peaks = [...basins.keys()].sort((a, b) => basins.get(a)!.prob - basins.get(b)!.prob);
  for (const peak of peaks) {
    const b = basins.get(peak)!;
    if (b.prob >= minProbability || basins.size <= 1) continue;
    const touches = new Map<number, number>();
    for (const i of b.members) {
      const x = i % width;
      const y = (i - x) / width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const p = peakOf[yy * width + xx];
        if (p >= 0 && p !== peak && basins.has(p)) touches.set(p, (touches.get(p) ?? 0) + 1);
      }
    }
    if (!touches.size) continue;
    const target = [...touches.entries()].sort((a, c) => c[1] - a[1])[0][0];
    const t = basins.get(target)!;
    t.prob += b.prob;
    t.cells += b.cells;
    t.sx += b.sx;
    t.sy += b.sy;
    for (const i of b.members) {
      t.members.push(i);
      peakOf[i] = target;
    }
    basins.delete(peak);
  }

  let maxV = 0;
  for (let i = 0; i < n; i++) if (smoothed[i] > maxV) maxV = smoothed[i];

  const hotspots: Hotspot[] = [...basins.entries()]
    .filter(([, b]) => b.prob >= minProbability)
    .sort((a, b) => b[1].prob - a[1].prob)
    .slice(0, maxHotspots)
    .map(([peak, b], idx) => {
      let wsum = 0;
      for (const i of b.members) wsum += smoothed[i];
      return {
        rank: idx + 1,
        col: peak % width,
        row: Math.floor(peak / width),
        centroidCol: wsum > 0 ? b.sx / wsum : (peak % width) + 0.5,
        centroidRow: wsum > 0 ? b.sy / wsum : Math.floor(peak / width) + 0.5,
        probability: b.prob,
        cells: b.cells,
        relativePeak: maxV > 0 ? smoothed[peak] / maxV : 0,
      };
    });

  hotspots.forEach((h, idx) => {
    for (const [peak] of basins) {
      if (peak === h.row * width + h.col) {
        for (const i of basins.get(peak)!.members) labels[i] = idx;
      }
    }
  });

  return { hotspots, smoothed, labels };
}
