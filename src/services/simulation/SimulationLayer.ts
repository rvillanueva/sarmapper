import type * as MapboxGL from 'mapbox-gl';
import mapboxgl from '../mapboxgl';
import type { SimulationOutput } from './simulate';
import { STRATEGIES, type StrategyId } from './strategies';

export type SimulationDisplayMode = 'final' | 'paths';

export interface SimulationDisplayOptions {
  mode: SimulationDisplayMode;
  showTracks: boolean;
  /** Rank of the hotspot whose outline is highlighted. */
  selectedRank: number | null;
  /** Rank of the trail segment that is highlighted. */
  selectedSegment: number | null;
}

// Purple, so simulated contours never read as the orange LPB distance rings
// drawn alongside them.
export const CONTAINMENT_COLOR = '#5e3c99';
export const CONTAINMENT_COLOR_DARK = '#3f2470';
/** Ranked trail segments: teal, apart from the purple contours and orange rings. */
export const SEGMENT_COLOR = '#0b7285';
const CORRIDOR_COLOR: [number, number, number] = [94, 60, 153];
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
 * Single-hue RGBA pixels (row 0 = north) for the cells inside the `cutoff`
 * containment region: opaque where probability is concentrated, fading to
 * transparent at the edge, so the basemap stays readable.
 */
export function renderDensityPixels(
  density: Float32Array,
  width: number,
  height: number,
  color: [number, number, number] = CORRIDOR_COLOR,
  cutoff = 0.95,
): Uint8ClampedArray {
  const rank = containmentRank(density);
  const px = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const r = rank[i];
    if (r > cutoff) continue;
    px[i * 4] = color[0];
    px[i * 4 + 1] = color[1];
    px[i * 4 + 2] = color[2];
    px[i * 4 + 3] = Math.round(255 * (0.08 + 0.62 * Math.pow(1 - r / cutoff, 0.8)));
  }
  return px;
}

const IDS = {
  corridors: 'sim-corridors',
  containment: 'sim-containment',
  containmentFill: 'sim-containment-fill',
  containmentCasing: 'sim-containment-casing',
  containmentLine: 'sim-containment-line',
  containmentLineOuter: 'sim-containment-line-outer',
  hotspotPolys: 'sim-hotspot-polys',
  hotspotOutline: 'sim-hotspot-outline',
  hotspotOutlineFaint: 'sim-hotspot-outline-faint',
  tracks: 'sim-tracks',
  badges: 'sim-badges',
  badgeLayer: 'sim-badge-layer',
  segments: 'sim-trail-segments',
  segmentCasing: 'sim-trail-segment-casing',
  segmentLine: 'sim-trail-segment-line',
  segmentSelected: 'sim-trail-segment-selected',
  segmentLabels: 'sim-trail-segment-labels',
};
const BADGE_IMAGE = 'sim-badge';
const LAYER_IDS = [
  IDS.segmentLabels, IDS.segmentSelected, IDS.segmentLine, IDS.segmentCasing,
  IDS.badgeLayer, IDS.tracks, IDS.hotspotOutline, IDS.hotspotOutlineFaint,
  IDS.containmentLineOuter, IDS.containmentLine, IDS.containmentCasing, IDS.containmentFill, IDS.corridors,
];
const SOURCE_IDS = [IDS.segments, IDS.badges, IDS.tracks, IDS.hotspotPolys, IDS.containment, IDS.corridors];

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

/** Dark numbered badge (the number is drawn by the symbol layer). */
function badgeImage(size = 44) {
  const data = new Uint8ClampedArray(size * size * 4);
  const c = size / 2;
  const outer = size / 2 - 1;
  const inner = outer - 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const i = (y * size + x) * 4;
      const aOuter = Math.max(0, Math.min(1, outer - d + 0.5));
      if (aOuter <= 0) continue;
      const isInk = d <= inner;
      const aInner = Math.max(0, Math.min(1, inner - d + 0.5));
      const r = isInk ? 26 : 255;
      const g = isInk ? 24 : 255;
      const b = isInk ? 22 : 255;
      // Blend ink into the white ring at the inner edge.
      const t = isInk ? aInner : 0;
      data[i] = Math.round(r * t + 255 * (1 - t));
      data[i + 1] = Math.round(g * t + 255 * (1 - t));
      data[i + 2] = Math.round(b * t + 255 * (1 - t));
      data[i + 3] = Math.round(255 * aOuter);
    }
  }
  return { width: size, height: size, data };
}

/** Draws a SimulationOutput onto a Mapbox map and redraws after style changes. */
export default class SimulationLayer {
  private map: MapboxGL.Map | null = null;
  private output: SimulationOutput | null = null;
  private options: SimulationDisplayOptions = { mode: 'final', showTracks: false, selectedRank: null, selectedSegment: null };
  private corridorUrl: string | null = null;
  private waitingForStyle = false;
  private popup: MapboxGL.Popup | null = null;
  private onSelect: ((rank: number) => void) | null = null;
  private onSelectSegment: ((rank: number) => void) | null = null;

  addTo(map: MapboxGL.Map) {
    this.map = map;
    this.attachInteractions(map);
  }

  get hasOutput() {
    return this.output != null;
  }

  /** Called when a hotspot badge on the map is clicked. */
  setOnSelect(fn: ((rank: number) => void) | null) {
    this.onSelect = fn;
  }

  /** Called when a trail segment on the map is clicked. */
  setOnSelectSegment(fn: ((rank: number) => void) | null) {
    this.onSelectSegment = fn;
  }

  setOutput(output: SimulationOutput | null) {
    this.output = output;
    this.corridorUrl = null;
    this.options.selectedRank = null;
    this.options.selectedSegment = null;
    this.render();
  }

  setOptions(options: Partial<SimulationDisplayOptions>) {
    const onlySelection = Object.keys(options).every(k => k === 'selectedRank' || k === 'selectedSegment');
    this.options = { ...this.options, ...options };
    if (onlySelection && this.map?.getLayer(IDS.hotspotOutline)) this.applySelection();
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

    if (this.options.mode === 'paths') {
      map.addSource(IDS.corridors, { type: 'image', url: this.corridorImageUrl(out), coordinates: out.grid.corners });
      add({
        id: IDS.corridors,
        type: 'raster',
        source: IDS.corridors,
        paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
      });
    } else {
      this.addContainment(out, add);
      this.addHotspotOutlines(out, add);
      this.addTrailSegments(out, add);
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

    this.addBadges(out, add);
    this.applySelection();
  }

  private addContainment(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    const map = this.map!;
    map.addSource(IDS.containment, { type: 'geojson', data: out.containmentPolygons as GeoJSON.FeatureCollection });
    // Nested regions stack, so the fill deepens toward the most likely area.
    // It stays faint when zoomed out, where the lines carry the information.
    const levelOpacity = (scale: number): MapboxGL.ExpressionSpecification =>
      ['match', ['get', 'level'], 50, 0.14 * scale, 75, 0.09 * scale, 0.06 * scale];
    add({
      id: IDS.containmentFill,
      type: 'fill',
      source: IDS.containment,
      paint: {
        'fill-color': CONTAINMENT_COLOR,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, levelOpacity(0.5), 12, levelOpacity(1)],
      },
    });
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
    // The outermost (95%) line is dashed; dasharray isn't data-driven, hence a separate layer.
    add({
      id: IDS.containmentLineOuter,
      type: 'line',
      source: IDS.containment,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': CONTAINMENT_COLOR, 'line-width': 1.25, 'line-dasharray': [3, 2] },
      filter: ['==', ['get', 'level'], 95],
    });
  }

  private addHotspotOutlines(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    this.map!.addSource(IDS.hotspotPolys, { type: 'geojson', data: out.hotspotPolygons as GeoJSON.FeatureCollection });
    // Unselected hotspots only get a faint outline, and only when zoomed in.
    add({
      id: IDS.hotspotOutlineFaint,
      type: 'line',
      source: IDS.hotspotPolys,
      minzoom: 12,
      paint: { 'line-color': INK, 'line-width': 1, 'line-opacity': 0.35, 'line-dasharray': [2, 2] },
    });
    add({
      id: IDS.hotspotOutline,
      type: 'line',
      source: IDS.hotspotPolys,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': INK, 'line-width': 2.5, 'line-opacity': 0.9 },
      filter: ['==', ['get', 'rank'], -1],
    }, true);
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

  private addBadges(out: SimulationOutput, add: (l: Parameters<MapboxGL.Map['addLayer']>[0], top?: boolean) => void) {
    if (!out.hotspots.length) return;
    const map = this.map!;
    if (!map.hasImage(BADGE_IMAGE)) map.addImage(BADGE_IMAGE, badgeImage(), { pixelRatio: 2 });
    map.addSource(IDS.badges, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: out.hotspots.map(h => ({
          type: 'Feature',
          properties: { rank: h.rank, areaKm2: h.areaKm2, nearIpp: h.nearIpp },
          geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
        })),
      },
    });
    // Symbols (not circles) so overlapping badges collide; rank 1 wins.
    add({
      id: IDS.badgeLayer,
      type: 'symbol',
      source: IDS.badges,
      layout: {
        'icon-image': BADGE_IMAGE,
        // A hotspot on the IPP would sit under the IPP marker: nudge it up-right.
        'icon-offset': ['case', ['get', 'nearIpp'], ['literal', [18, -18]], ['literal', [0, 0]]],
        'text-offset': ['case', ['get', 'nearIpp'], ['literal', [18 / 11, -18 / 11]], ['literal', [0, 0]]],
        'text-field': ['to-string', ['get', 'rank']],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'symbol-sort-key': ['get', 'rank'],
        'icon-allow-overlap': false,
        'text-allow-overlap': false,
        'icon-padding': 2,
      },
      paint: { 'text-color': '#ffffff' },
    }, true);
  }

  private applySelection() {
    const map = this.map;
    if (!map) return;
    const rank = this.options.selectedRank ?? -1;
    if (map.getLayer(IDS.hotspotOutline)) map.setFilter(IDS.hotspotOutline, ['==', ['get', 'rank'], rank]);
    if (map.getLayer(IDS.hotspotOutlineFaint)) map.setFilter(IDS.hotspotOutlineFaint, ['!=', ['get', 'rank'], rank]);
    const segment = this.options.selectedSegment ?? -1;
    if (map.getLayer(IDS.segmentSelected)) map.setFilter(IDS.segmentSelected, ['==', ['get', 'rank'], segment]);
  }

  /** Hover popups and click-to-select on badges. Layer-scoped handlers survive style changes. */
  private attachInteractions(map: MapboxGL.Map) {
    map.on('mouseenter', IDS.badgeLayer, e => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features?.[0];
      if (!f) return;
      const { rank, areaKm2 } = f.properties as { rank: number; areaKm2: number };
      this.popup?.remove();
      this.popup = new mapboxgl.Popup({ closeButton: false, offset: 14, className: 'sim-hotspot-popup' })
        .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
        .setHTML(
          `<div style="font:12px/1.3 var(--font-sans, sans-serif)"><strong>Hotspot ${rank}</strong><br/>` +
          `Simulated cluster · ${Number(areaKm2).toFixed(1)} km²</div>`,
        )
        .addTo(map);
    });
    map.on('mouseleave', IDS.badgeLayer, () => {
      map.getCanvas().style.cursor = '';
      this.popup?.remove();
      this.popup = null;
    });
    map.on('click', IDS.badgeLayer, e => {
      const rank = Number(e.features?.[0]?.properties?.rank);
      if (rank && this.onSelect) this.onSelect(rank);
    });

    map.on('mouseenter', IDS.segmentLine, e => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features?.[0];
      if (!f) return;
      const { rank, lengthKm, name, kind } = f.properties as { rank: number; lengthKm: number; name: string; kind: string };
      this.popup?.remove();
      const title = name ? escapeHtml(name) : kind === 'road' ? 'Road' : 'Trail';
      this.popup = new mapboxgl.Popup({ closeButton: false, offset: 10, className: 'sim-hotspot-popup' })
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
      const rank = Number(e.features?.[0]?.properties?.rank);
      if (rank && this.onSelectSegment) this.onSelectSegment(rank);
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

  private corridorImageUrl(out: SimulationOutput): string {
    if (this.corridorUrl) return this.corridorUrl;
    const { width, height } = out.grid;
    const pixels = renderDensityPixels(out.pathDensity, width, height, CORRIDOR_COLOR);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    this.corridorUrl = canvas.toDataURL('image/png');
    return this.corridorUrl;
  }
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
