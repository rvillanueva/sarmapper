import type * as MapboxGL from 'mapbox-gl';
import mapboxgl from '../mapboxgl';
import type { SimulationOutput } from './simulate';
import { STRATEGIES, type StrategyId } from './strategies';
import { gaussianBlur } from './density';

export type SimulationDisplayMode = 'final' | 'paths';

export interface SimulationDisplayOptions {
  mode: SimulationDisplayMode;
  showTracks: boolean;
  /** Outline the core and extent contours over the found-location shading. */
  showContours: boolean;
  /** Rank of the trail segment that is highlighted. */
  selectedSegment: number | null;
  /** Rank of the search assignment that is highlighted. */
  selectedAssignment: number | null;
  /**
   * Fade a pale basemap under the density shading so it stands out. Off
   * for dark and satellite maps, where a white wash would just turn them grey.
   */
  washBasemap: boolean;
}

// Purple, so simulated contours never read as the orange LPB distance rings
// drawn alongside them.
export const CONTAINMENT_COLOR = '#5e3c99';
export const CONTAINMENT_COLOR_DARK = '#3f2470';
/** Ranked trail segments: teal, apart from the purple contours and orange rings. */
export const SEGMENT_COLOR = '#0b7285';
/** Suggested search assignments: dark routes over the teal segments, labelled A1, A2, ... */
export const ASSIGNMENT_COLOR = '#1a1816';
type Rgb = [number, number, number];

/**
 * Shading ramps, light to dark, darkening where the most simulated subjects
 * were. Saturated so they don't turn grey over green or hillshaded maps, and
 * a different hue per view so the two can't be mistaken for each other:
 * blue-violet for travel corridors, magenta to wine for found locations
 * (clear of the orange rings, teal trail segments and blue water).
 */
export const SHADING_RAMPS: Record<SimulationDisplayMode, { low: Rgb; high: Rgb }> = {
  paths: { low: [178, 92, 232], high: [74, 14, 128] },
  final: { low: [226, 72, 164], high: [112, 0, 50] },
};
const INK = '#1a1816';

export const STRATEGY_COLORS: Record<StrategyId, string> = {
  route: '#7b3294',
  random: '#6e6960',
  direction: '#1a1816',
  viewEnhancing: '#e25b2a',
  downhill: '#008837',
  drainage: '#2166ac',
};

/**
 * For every cell, the share of total probability held by cells at least as
 * dense: 0 for the hottest cell, 0.5 on the edge of the 50% containment
 * region, and so on.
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

/**
 * RGBA pixels (row 0 = north) for the cells inside the `cutoff`
 * containment region: opaque where probability is concentrated, fading to
 * transparent at the edge, so the basemap stays readable.
 */
export function renderDensityPixels(
  density: Float32Array,
  width: number,
  height: number,
  low: Rgb = SHADING_RAMPS.paths.low,
  high: Rgb = SHADING_RAMPS.paths.high,
  cutoff = 0.95,
  /** Opacity at the edge of the cutoff region; 0 lets sparse tails fade out. */
  edgeAlpha = 0.12,
): Uint8ClampedArray {
  const rank = containmentRank(density);
  const px = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const r = rank[i];
    if (r > cutoff) continue;
    // 1 at the busiest cell, 0 at the edge of the cutoff region.
    const t = 1 - r / cutoff;
    // Colour darkens late, so only the main corridors go deep purple.
    const c = t * t;
    px[i * 4] = Math.round(low[0] + (high[0] - low[0]) * c);
    px[i * 4 + 1] = Math.round(low[1] + (high[1] - low[1]) * c);
    px[i * 4 + 2] = Math.round(low[2] + (high[2] - low[2]) * c);
    // Opacity rises early, so mid-traffic corridors read clearly too.
    px[i * 4 + 3] = Math.round(255 * (edgeAlpha + (0.92 - edgeAlpha) * Math.pow(t, 0.55)));
  }
  return px;
}

const IDS = {
  corridors: 'sim-corridors',
  found: 'sim-found',
  corridorVeil: 'sim-corridor-veil',
  containment: 'sim-containment',
  containmentCasing: 'sim-containment-casing',
  containmentLine: 'sim-containment-line',
  containmentLineOuter: 'sim-containment-line-outer',
  tracks: 'sim-tracks',
  segments: 'sim-trail-segments',
  segmentCasing: 'sim-trail-segment-casing',
  segmentLine: 'sim-trail-segment-line',
  segmentSelected: 'sim-trail-segment-selected',
  segmentLabels: 'sim-trail-segment-labels',
  assignments: 'sim-assignments',
  assignmentStarts: 'sim-assignment-starts',
  assignmentLine: 'sim-assignment-line',
  assignmentSelectedCasing: 'sim-assignment-selected-casing',
  assignmentSelected: 'sim-assignment-selected',
  assignmentStart: 'sim-assignment-start',
  assignmentLabels: 'sim-assignment-labels',
};
const LAYER_IDS = [
  IDS.assignmentLabels, IDS.assignmentStart, IDS.assignmentSelected, IDS.assignmentSelectedCasing, IDS.assignmentLine,
  IDS.segmentLabels, IDS.segmentSelected, IDS.segmentLine, IDS.segmentCasing,
  IDS.tracks,
  IDS.containmentLineOuter, IDS.containmentLine, IDS.containmentCasing, IDS.corridors, IDS.found, IDS.corridorVeil,
];
const SOURCE_IDS = [IDS.assignmentStarts, IDS.assignments, IDS.segments, IDS.tracks, IDS.containment, IDS.corridors, IDS.found];

/**
 * The basemap layer to insert data layers beneath: the first road/trail
 * layer, or failing that the first label layer, so trails, roads and place
 * names stay readable on top of the simulation.
 */
function findBeforeId(map: MapboxGL.Map): string | undefined {
  const layers = map.getStyle()?.layers ?? [];
  const own = (id: string) => id.startsWith('sim-');
  const route = layers.find(l => !own(l.id) && /^(tunnel|road|bridge)[-_]/.test(l.id));
  if (route) return route.id;
  return layers.find(l => !own(l.id) && l.type === 'symbol')?.id;
}

/** Draws a SimulationOutput onto a Mapbox map and redraws after style changes. */
export default class SimulationLayer {
  private map: MapboxGL.Map | null = null;
  private output: SimulationOutput | null = null;
  private options: SimulationDisplayOptions = { mode: 'final', showTracks: false, showContours: false, selectedSegment: null, selectedAssignment: null, washBasemap: true };
  /** Rendered density images, by display mode. */
  private imageUrls: Partial<Record<SimulationDisplayMode, string>> = {};
  private waitingForStyle = false;
  private popup: MapboxGL.Popup | null = null;
  private onSelectSegment: ((rank: number) => void) | null = null;
  private onSelectAssignment: ((rank: number) => void) | null = null;

  addTo(map: MapboxGL.Map) {
    this.map = map;
    this.attachInteractions(map);
  }

  get hasOutput() {
    return this.output != null;
  }

  /** Called when a trail segment on the map is clicked. */
  setOnSelectSegment(fn: ((rank: number) => void) | null) {
    this.onSelectSegment = fn;
  }

  /** Called when a search assignment's route on the map is clicked. */
  setOnSelectAssignment(fn: ((rank: number) => void) | null) {
    this.onSelectAssignment = fn;
  }

  setOutput(output: SimulationOutput | null) {
    this.output = output;
    this.imageUrls = {};
    this.options.selectedSegment = null;
    this.options.selectedAssignment = null;
    this.render();
  }

  setOptions(options: Partial<SimulationDisplayOptions>) {
    const onlySelection = Object.keys(options).every(k => k === 'selectedSegment' || k === 'selectedAssignment');
    this.options = { ...this.options, ...options };
    if (onlySelection && (this.map?.getLayer(IDS.segmentSelected) || this.map?.getLayer(IDS.assignmentLine))) this.applySelection();
    else this.render();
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
    const before = findBeforeId(map);
    const add = (layer: Parameters<MapboxGL.Map['addLayer']>[0], onTop = false) =>
      map.addLayer(layer, onTop ? undefined : before);

    // Both views are a density shading: where simulated subjects ended up
    // ('final') or every cell they passed through ('paths').
    // Wash out the basemap's colour (not its roads, trails or labels, which
    // sit above) so the shading carries the contrast.
    if (this.options.washBasemap) {
      add({ id: IDS.corridorVeil, type: 'background', paint: { 'background-color': '#ffffff', 'background-opacity': 0.45 } });
    }
    const mode = this.options.mode;
    const id = mode === 'paths' ? IDS.corridors : IDS.found;
    map.addSource(id, { type: 'image', url: this.densityImageUrl(out, mode), coordinates: out.grid.corners });
    add({
      id,
      type: 'raster',
      source: id,
      paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    });
    if (mode === 'final') {
      if (this.options.showContours) this.addContainment(out, add);
      this.addTrailSegments(out, add);
      this.addAssignments(out, add);
    }

    if (this.options.showTracks && out.tracks.length) {
      map.addSource(IDS.tracks, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: out.tracks.map(t => ({
            type: 'Feature',
            properties: { color: STRATEGY_COLORS[t.strategy], label: STRATEGIES[t.strategy].label },
            geometry: { type: 'LineString', coordinates: t.coordinates },
          })),
        },
      });
      add({
        id: IDS.tracks,
        type: 'line',
        source: IDS.tracks,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 1, 'line-opacity': 0.6 },
      });
    }

    this.applySelection();
  }

  private addContainment(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    const map = this.map!;
    map.addSource(IDS.containment, { type: 'geojson', data: out.containmentPolygons as GeoJSON.FeatureCollection });
    // Lines only: the shading underneath already shows density.
    add({
      id: IDS.containmentCasing,
      type: 'line',
      source: IDS.containment,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['match', ['get', 'level'], 50, 4, 3], 'line-opacity': 0.85 },
    });
    add({
      id: IDS.containmentLine,
      type: 'line',
      source: IDS.containment,
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'level'], 50, CONTAINMENT_COLOR_DARK, CONTAINMENT_COLOR],
        'line-width': ['match', ['get', 'level'], 50, 2, 1.5],
      },
      filter: ['!=', ['get', 'level'], 95],
    });
    // The outer extent is dashed; dasharray isn't data-driven, hence a separate layer.
    add({
      id: IDS.containmentLineOuter,
      type: 'line',
      source: IDS.containment,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': CONTAINMENT_COLOR, 'line-width': 1.25, 'line-dasharray': [3, 2] },
      filter: ['==', ['get', 'level'], 95],
    });
  }

  /**
   * Ranked trail segments, drawn above the basemap's own trails. Line
   * weight and opacity follow the segment's share of simulated subjects
   * relative to the top segment.
   */
  private addTrailSegments(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    const segments = out.trailSegments ?? [];
    if (!segments.length) return;
    const top = segments[0].probability || 1;
    this.map!.addSource(IDS.segments, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: segments.map(sg => ({
          type: 'Feature',
          properties: {
            rank: sg.rank,
            relative: sg.probability / top,
            lengthKm: sg.lengthKm,
            name: sg.name ?? '',
            kind: sg.kind,
          },
          geometry: { type: 'LineString', coordinates: sg.coordinates },
        })),
      },
    });
    const width: MapboxGL.ExpressionSpecification = ['interpolate', ['linear'], ['get', 'relative'], 0, 2, 1, 5];
    add({
      id: IDS.segmentCasing,
      type: 'line',
      source: IDS.segments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['+', width, 3], 'line-opacity': 0.8 },
    }, true);
    add({
      id: IDS.segmentLine,
      type: 'line',
      source: IDS.segments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': SEGMENT_COLOR,
        'line-width': width,
        'line-opacity': ['interpolate', ['linear'], ['get', 'relative'], 0, 0.45, 1, 0.95],
      },
    }, true);
    add({
      id: IDS.segmentSelected,
      type: 'line',
      source: IDS.segments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': INK, 'line-width': ['+', width, 2], 'line-opacity': 0.9 },
      filter: ['==', ['get', 'rank'], -1],
    }, true);
    add({
      id: IDS.segmentLabels,
      type: 'symbol',
      source: IDS.segments,
      minzoom: 12,
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['concat', 'T', ['to-string', ['get', 'rank']]],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 10,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': SEGMENT_COLOR, 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    }, true);
  }

  /**
   * Suggested search assignments: each route as a thin dashed line with its
   * A-number, and the selected one drawn solid with a dot where the team
   * sets off.
   */
  private addAssignments(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    const assignments = out.assignments ?? [];
    if (!assignments.length) return;
    const map = this.map!;
    map.addSource(IDS.assignments, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: assignments.map(a => ({
          type: 'Feature',
          properties: {
            rank: a.rank,
            lengthKm: a.lengthKm,
            hours: a.hours,
            name: a.names.join(' → '),
            start: a.start,
            kind: a.kind,
          },
          geometry: { type: 'LineString', coordinates: a.coordinates },
        })),
      },
    });
    map.addSource(IDS.assignmentStarts, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: assignments.map(a => ({
          type: 'Feature',
          properties: { rank: a.rank },
          geometry: { type: 'Point', coordinates: [a.lng, a.lat] },
        })),
      },
    });
    add({
      id: IDS.assignmentLine,
      type: 'line',
      source: IDS.assignments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ASSIGNMENT_COLOR, 'line-width': 1.5, 'line-opacity': 0.75, 'line-dasharray': [2, 2] },
    }, true);
    add({
      id: IDS.assignmentSelectedCasing,
      type: 'line',
      source: IDS.assignments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 },
      filter: ['==', ['get', 'rank'], -1],
    }, true);
    add({
      id: IDS.assignmentSelected,
      type: 'line',
      source: IDS.assignments,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ASSIGNMENT_COLOR, 'line-width': 3 },
      filter: ['==', ['get', 'rank'], -1],
    }, true);
    add({
      id: IDS.assignmentStart,
      type: 'circle',
      source: IDS.assignmentStarts,
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffffff',
        'circle-stroke-color': ASSIGNMENT_COLOR,
        'circle-stroke-width': 2,
      },
      filter: ['==', ['get', 'rank'], -1],
    }, true);
    add({
      id: IDS.assignmentLabels,
      type: 'symbol',
      source: IDS.assignments,
      minzoom: 11,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 400,
        'text-field': ['concat', 'A', ['to-string', ['get', 'rank']]],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-keep-upright': true,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': ASSIGNMENT_COLOR, 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
    }, true);
  }

  private applySelection() {
    const map = this.map;
    if (!map) return;
    const segment = this.options.selectedSegment ?? -1;
    if (map.getLayer(IDS.segmentSelected)) map.setFilter(IDS.segmentSelected, ['==', ['get', 'rank'], segment]);
    const assignment = this.options.selectedAssignment ?? -1;
    for (const id of [IDS.assignmentSelectedCasing, IDS.assignmentSelected, IDS.assignmentStart]) {
      if (map.getLayer(id)) map.setFilter(id, ['==', ['get', 'rank'], assignment]);
    }
  }

  /** Hover popups and click-to-select on trail segments. Layer-scoped handlers survive style changes. */
  private attachInteractions(map: MapboxGL.Map) {
    map.on('mouseenter', IDS.segmentLine, e => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features?.[0];
      if (!f) return;
      const { rank, lengthKm, name, kind } = f.properties as { rank: number; lengthKm: number; name: string; kind: string };
      this.popup?.remove();
      const title = name ? escapeHtml(name) : kind === 'road' ? 'Road' : 'Trail';
      this.popup = new mapboxgl.Popup({ closeButton: false, offset: 10, className: 'sim-popup' })
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font:12px/1.3 var(--font-sans, sans-serif)"><strong>Trail segment T${rank}</strong><br/>` +
          `${title} · ${Number(lengthKm).toFixed(1)} km</div>`,
        )
        .addTo(map);
    });
    map.on('mouseleave', IDS.segmentLine, () => {
      map.getCanvas().style.cursor = '';
      this.popup?.remove();
      this.popup = null;
    });
    map.on('click', IDS.segmentLine, e => {
      // A click on a route that runs along the segment selects the route instead.
      if (map.getLayer(IDS.assignmentLine) && map.queryRenderedFeatures(e.point, { layers: [IDS.assignmentLine] }).length) return;
      const rank = Number(e.features?.[0]?.properties?.rank);
      if (rank && this.onSelectSegment) this.onSelectSegment(rank);
    });
    map.on('mouseenter', IDS.assignmentLine, e => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features?.[0];
      if (!f) return;
      const { rank, lengthKm, hours, name, start, kind } = f.properties as {
        rank: number; lengthKm: number; hours: number; name: string; start: string; kind: string;
      };
      this.popup?.remove();
      this.popup = new mapboxgl.Popup({ closeButton: false, offset: 10, className: 'sim-popup' })
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font:12px/1.3 var(--font-sans, sans-serif)"><strong>Assignment A${rank}</strong>` +
          ` · ${kind === 'flood' ? 'inner ring' : 'hotspot'}<br/>` +
          `${name ? `${escapeHtml(name)}<br/>` : ''}` +
          `${Number(lengthKm).toFixed(1)} km from ${start === 'road' ? 'road' : 'LKP'} · ~${Number(hours).toFixed(1)} h</div>`,
        )
        .addTo(map);
    });
    map.on('mouseleave', IDS.assignmentLine, () => {
      map.getCanvas().style.cursor = '';
      this.popup?.remove();
      this.popup = null;
    });
    map.on('click', IDS.assignmentLine, e => {
      const rank = Number(e.features?.[0]?.properties?.rank);
      if (rank && this.onSelectAssignment) this.onSelectAssignment(rank);
    });
  }

  remove() {
    const map = this.map;
    if (!map) return;
    for (const id of LAYER_IDS) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of SOURCE_IDS) if (map.getSource(id)) map.removeSource(id);
    this.popup?.remove();
    this.popup = null;
  }

  private densityImageUrl(out: SimulationOutput, mode: SimulationDisplayMode): string {
    const cached = this.imageUrls[mode];
    if (cached) return cached;
    const { width, height } = out.grid;
    // End points are far sparser than steps: smooth them further and let the
    // tail fade out, or scattered single endpoints read as specks.
    const pixels = mode === 'paths'
      ? renderDensityPixels(out.pathDensity, width, height)
      : renderDensityPixels(
        gaussianBlur(out.density, width, height, 2), width, height,
        SHADING_RAMPS.final.low, SHADING_RAMPS.final.high, 0.9, 0,
      );
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    this.imageUrls[mode] = url;
    return url;
  }
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
