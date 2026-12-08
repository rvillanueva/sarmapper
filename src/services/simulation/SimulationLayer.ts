import type * as MapboxGL from 'mapbox-gl';
import type { SimulationOutput } from './simulate';
import { STRATEGIES, type StrategyId } from './strategies';

export type SimulationDisplayMode = 'final' | 'paths';

export interface SimulationDisplayOptions {
  mode: SimulationDisplayMode;
  showTracks: boolean;
  showHotspots: boolean;
}

/** Same ramp as the statistical heatmap, ordered high → low probability. */
const RAMP: [number, [number, number, number]][] = [
  [0, [215, 25, 28]],
  [0.25, [253, 174, 97]],
  [0.5, [255, 255, 191]],
  [0.75, [171, 217, 233]],
  [0.95, [44, 123, 182]],
];

export const STRATEGY_COLORS: Record<StrategyId, string> = {
  route: '#7b3294',
  random: '#6e6960',
  direction: '#1a1816',
  viewEnhancing: '#e25b2a',
  downhill: '#008837',
  drainage: '#2166ac',
};

function rampColor(t: number): [number, number, number] {
  for (let i = 1; i < RAMP.length; i++) {
    if (t <= RAMP[i][0]) {
      const [t0, c0] = RAMP[i - 1];
      const [t1, c1] = RAMP[i];
      const f = (t - t0) / (t1 - t0);
      return [0, 1, 2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * f)) as [number, number, number];
    }
  }
  return RAMP[RAMP.length - 1][1];
}

/**
 * For every cell, the share of total probability held by cells at least as
 * dense: 0 for the hottest cell, 0.5 on the edge of the 50% containment
 * region, and so on. Planners read shading in these terms.
 */
export function containmentRank(density: Float32Array): Float32Array {
  const n = density.length;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => density[b] - density[a]);
  let total = 0;
  for (let i = 0; i < n; i++) total += density[i];
  const rank = new Float32Array(n).fill(1);
  if (total <= 0) return rank;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const i = order[k];
    if (density[i] <= 0) break;
    acc += density[i];
    rank[i] = acc / total;
  }
  return rank;
}

/** RGBA pixels (row 0 = north) shading the 95% containment region. */
export function renderDensityPixels(
  density: Float32Array,
  width: number,
  height: number,
  labels?: Int32Array | null,
  cutoff = 0.95,
): Uint8ClampedArray {
  const rank = containmentRank(density);
  const px = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const r = rank[i];
    if (r > cutoff) continue;
    const [cr, cg, cb] = rampColor(r);
    px[i * 4] = cr;
    px[i * 4 + 1] = cg;
    px[i * 4 + 2] = cb;
    px[i * 4 + 3] = Math.round(255 * (0.78 - 0.4 * (r / cutoff)));
  }
  if (labels) {
    // Outline hotspot basins.
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const l = labels[i];
        if (l < 0) continue;
        const edge =
          (x > 0 && labels[i - 1] !== l) ||
          (x < width - 1 && labels[i + 1] !== l) ||
          (y > 0 && labels[i - width] !== l) ||
          (y < height - 1 && labels[i + width] !== l);
        if (edge) {
          px[i * 4] = 26;
          px[i * 4 + 1] = 24;
          px[i * 4 + 2] = 22;
          px[i * 4 + 3] = 200;
        }
      }
    }
  }
  return px;
}

const IDS = {
  density: 'sim-density',
  tracks: 'sim-tracks',
  hotspots: 'sim-hotspots',
  hotspotLabels: 'sim-hotspot-labels',
};

/** Draws a SimulationOutput onto a Mapbox map and redraws after style changes. */
export default class SimulationLayer {
  private map: MapboxGL.Map | null = null;
  private output: SimulationOutput | null = null;
  private options: SimulationDisplayOptions = { mode: 'final', showTracks: false, showHotspots: true };
  private imageCache: { key: string; url: string } | null = null;
  private waitingForStyle = false;

  addTo(map: MapboxGL.Map) {
    this.map = map;
  }

  get hasOutput() {
    return this.output != null;
  }

  setOutput(output: SimulationOutput | null) {
    this.output = output;
    this.imageCache = null;
    this.render();
  }

  setOptions(options: Partial<SimulationDisplayOptions>) {
    this.options = { ...this.options, ...options };
    this.render();
  }

  clear() {
    this.setOutput(null);
  }

  /** Re-add layers (e.g. after a style switch removed them). */
  render() {
    const map = this.map;
    if (!map) return;
    if (!map.isStyleLoaded()) {
      if (!this.waitingForStyle) {
        this.waitingForStyle = true;
        map.once('idle', () => {
          this.waitingForStyle = false;
          this.render();
        });
      }
      return;
    }
    this.remove();
    const out = this.output;
    if (!out) return;

    map.addSource(IDS.density, {
      type: 'image',
      url: this.densityImageUrl(out),
      coordinates: out.grid.corners,
    });
    map.addLayer({
      id: IDS.density,
      type: 'raster',
      source: IDS.density,
      paint: { 'raster-opacity': 0.85, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    });

    if (this.options.showTracks && out.tracks.length) {
      map.addSource(IDS.tracks, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: out.tracks.map(t => ({
            type: 'Feature',
            properties: { strategy: t.strategy, color: STRATEGY_COLORS[t.strategy], label: STRATEGIES[t.strategy].label },
            geometry: { type: 'LineString', coordinates: t.coordinates },
          })),
        },
      });
      map.addLayer({
        id: IDS.tracks,
        type: 'line',
        source: IDS.tracks,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.7 },
      });
    }

    if (this.options.showHotspots && out.hotspots.length) {
      map.addSource(IDS.hotspots, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: out.hotspots.map(h => ({
            type: 'Feature',
            properties: {
              rank: h.rank,
              label: `${h.rank} · ${(h.probability * 100).toFixed(0)}%`,
            },
            geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
          })),
        },
      });
      map.addLayer({
        id: IDS.hotspots,
        type: 'circle',
        source: IDS.hotspots,
        paint: {
          'circle-radius': 5,
          'circle-color': '#1a1816',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
      map.addLayer({
        id: IDS.hotspotLabels,
        type: 'symbol',
        source: IDS.hotspots,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
          'text-size': 12,
          'text-offset': [0, 1.2],
          'text-anchor': 'top',
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#1a1816', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
      });
    }
  }

  remove() {
    const map = this.map;
    if (!map) return;
    for (const id of [IDS.hotspotLabels, IDS.hotspots, IDS.tracks, IDS.density]) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    for (const id of [IDS.hotspots, IDS.tracks, IDS.density]) {
      if (map.getSource(id)) map.removeSource(id);
    }
  }

  private densityImageUrl(out: SimulationOutput): string {
    const key = this.options.mode;
    if (this.imageCache?.key === key) return this.imageCache.url;
    const { width, height } = out.grid;
    const density = this.options.mode === 'paths' ? out.pathDensity : out.density;
    const labels = this.options.mode === 'final' ? out.hotspotLabels : null;
    const pixels = renderDensityPixels(density, width, height, labels);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    this.imageCache = { key, url };
    return url;
  }
}
