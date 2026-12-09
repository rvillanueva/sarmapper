import type * as MapboxGL from 'mapbox-gl';
import LngLat from '../LngLat';
import type { Incident, IncidentPoint } from './Incident';

const SOURCE_ID = 'incidents';
const UNCERTAINTY_SOURCE_ID = 'incidents-uncertainty';

const LAYER_IDS = {
  uncertainty: 'incidents-uncertainty',
  trackCasing: 'incidents-track-casing',
  ringHalo: 'incidents-ring-halo',
  tracks: 'incidents-tracks',
  lkp: 'incidents-lkp',
  found: 'incidents-found',
  labels: 'incidents-labels',
} as const;

const CLICKABLE_LAYERS = [LAYER_IDS.tracks, LAYER_IDS.lkp, LAYER_IDS.found];

export const INCIDENT_COLORS = {
  alive: '#1f6fb2',
  deceased: '#1a1816',
  halo: '#ffffff',
};

type FeatureKind = 'track' | 'lkp' | 'found';

export interface IncidentFeature {
  type: 'Feature';
  properties: { id: string; kind: FeatureKind; outcome: string; label: string };
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: [number, number][] };
}

export function toIncidentFeatures(incidents: Incident[]): IncidentFeature[] {
  return incidents.flatMap((incident) => {
    const lkp: [number, number] = [incident.lkp.lng, incident.lkp.lat];
    const found: [number, number] = [incident.found.lng, incident.found.lat];
    const properties = (kind: FeatureKind, label: string) => ({
      id: incident.id,
      kind,
      outcome: incident.outcome,
      label,
    });
    return [
      {
        type: 'Feature' as const,
        properties: properties('track', ''),
        geometry: { type: 'LineString' as const, coordinates: [lkp, found] },
      },
      {
        type: 'Feature' as const,
        properties: properties('lkp', 'Last known'),
        geometry: { type: 'Point' as const, coordinates: lkp },
      },
      {
        type: 'Feature' as const,
        properties: properties('found', 'Found'),
        geometry: { type: 'Point' as const, coordinates: found },
      },
    ];
  });
}

function uncertaintyPolygon(point: IncidentPoint) {
  const center = new LngLat(point);
  const ring: [number, number][] = [];
  for (let bearing = 0; bearing <= 360; bearing += 6) {
    const p = center.moveTo(bearing % 360, point.uncertaintyM);
    ring.push([p.lng, p.lat]);
  }
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'Polygon' as const, coordinates: [ring] },
  };
}

const outcomeColor = [
  'match',
  ['get', 'outcome'],
  'found_alive',
  INCIDENT_COLORS.alive,
  INCIDENT_COLORS.deceased,
];

/**
 * Renders the incident database on the map as hollow rings: a small thin ring
 * at each last known point, a larger heavy ring where the subject was found,
 * and a dashed line between.
 * The selected incident is emphasised and shows its location-uncertainty radii.
 */
export default class IncidentsLayer {
  map: MapboxGL.Map | null = null;
  incidents: Incident[];
  visible = true;
  selectedId: string | null = null;
  onSelect: (id: string) => void = () => {};
  private listenersAttached = false;

  constructor(incidents: Incident[]) {
    this.incidents = incidents;
  }

  addTo(map: MapboxGL.Map) {
    this.map = map;
    this.render();
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    for (const layerId of CLICKABLE_LAYERS) {
      map.on('click', layerId, (evt) => {
        const feature = evt.features?.[0] as { properties?: { id?: unknown } } | undefined;
        const id = feature?.properties?.id;
        if (typeof id === 'string') this.onSelect(id);
      });
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    }
  }

  /** (Re)creates sources and layers; call again after a style change. */
  render() {
    const map = this.map;
    if (!map) return;
    for (const layerId of Object.values(LAYER_IDS)) {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
    }
    for (const sourceId of [SOURCE_ID, UNCERTAINTY_SOURCE_ID]) {
      if (map.getSource(sourceId)) map.removeSource(sourceId);
    }
    if (!this.visible) return;

    const selected = this.incidents.find((i) => i.id === this.selectedId);
    const isSelected = ['==', ['get', 'id'], this.selectedId ?? ''];
    const visibility = 'visible' as const;

    map.addSource(SOURCE_ID, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: toIncidentFeatures(this.incidents),
      },
    });
    map.addSource(UNCERTAINTY_SOURCE_ID, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: selected
          ? [uncertaintyPolygon(selected.lkp), uncertaintyPolygon(selected.found)]
          : [],
      },
    });

    map.addLayer({
      id: LAYER_IDS.uncertainty,
      type: 'fill',
      source: UNCERTAINTY_SOURCE_ID,
      layout: { visibility },
      paint: {
        'fill-color': INCIDENT_COLORS.deceased,
        'fill-opacity': 0.08,
        'fill-outline-color': INCIDENT_COLORS.deceased,
      },
    });
    // Light casing keeps tracks legible on dark and satellite basemaps.
    map.addLayer({
      id: LAYER_IDS.trackCasing,
      type: 'line',
      source: SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'track'],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': INCIDENT_COLORS.halo,
        'line-width': ['case', isSelected, 6, 4] as MapboxGL.ExpressionSpecification,
        'line-opacity': 0.6,
      },
    });
    map.addLayer({
      id: LAYER_IDS.tracks,
      type: 'line',
      source: SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'track'],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': outcomeColor as MapboxGL.ExpressionSpecification,
        'line-width': ['case', isSelected, 3, 1.5] as MapboxGL.ExpressionSpecification,
        'line-opacity': ['case', isSelected, 1, 0.7] as MapboxGL.ExpressionSpecification,
        'line-dasharray': [1, 2],
      },
    });
    // Ring sizes: LKP is small and thin, the find location larger and heavier.
    const ringRadius = [
      'case',
      ['==', ['get', 'kind'], 'found'],
      ['case', isSelected, 9, 7],
      ['case', isSelected, 6, 4],
    ] as MapboxGL.ExpressionSpecification;
    const ringStroke = [
      'case',
      ['==', ['get', 'kind'], 'found'],
      ['case', isSelected, 4, 3],
      ['case', isSelected, 3, 2],
    ] as MapboxGL.ExpressionSpecification;
    // White halo straddling each ring keeps it legible on any basemap.
    map.addLayer({
      id: LAYER_IDS.ringHalo,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['!=', ['get', 'kind'], 'track'],
      paint: {
        'circle-radius': ['-', ringRadius, 1] as MapboxGL.ExpressionSpecification,
        'circle-opacity': 0,
        'circle-stroke-color': INCIDENT_COLORS.halo,
        'circle-stroke-width': ['+', ringStroke, 2] as MapboxGL.ExpressionSpecification,
        'circle-stroke-opacity': 0.85,
      },
    });
    for (const kind of ['lkp', 'found'] as const) {
      map.addLayer({
        id: LAYER_IDS[kind],
        type: 'circle',
        source: SOURCE_ID,
        filter: ['==', ['get', 'kind'], kind],
        paint: {
          'circle-radius': ringRadius,
          'circle-opacity': 0,
          'circle-stroke-color': outcomeColor as MapboxGL.ExpressionSpecification,
          'circle-stroke-width': ringStroke,
        },
      });
    }
    map.addLayer({
      id: LAYER_IDS.labels,
      type: 'symbol',
      source: SOURCE_ID,
      filter: ['all', ['!=', ['get', 'kind'], 'track'], isSelected] as MapboxGL.FilterSpecification,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
        'text-size': 12,
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': INCIDENT_COLORS.deceased,
        'text-halo-color': INCIDENT_COLORS.halo,
        'text-halo-width': 2,
      },
    });
  }

  /** Keeps incident layers above layers added later (e.g. the probability heatmap). */
  bringToFront() {
    const map = this.map;
    if (!map) return;
    for (const layerId of Object.values(LAYER_IDS)) {
      if (map.getLayer(layerId)) map.moveLayer(layerId);
    }
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.render();
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.render();
  }

  /** Fits the map to the incident's LKP and find location. */
  focus(incident: Incident, { animate = true }: { animate?: boolean } = {}) {
    if (!this.map) return;
    const lngs = [incident.lkp.lng, incident.found.lng];
    const lats = [incident.lkp.lat, incident.found.lat];
    const container = this.map.getContainer();
    const padding = Math.max(
      20,
      Math.min(120, Math.floor(Math.min(container.clientWidth, container.clientHeight) / 4)),
    );
    this.map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding, maxZoom: 14, duration: animate ? 1500 : 0 },
    );
  }
}
