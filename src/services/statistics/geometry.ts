import RangeRing from './RangeRing';
import LngLat, { type LngLatInput } from '../LngLat';
import StatisticalBehavior, { type BehaviorData } from './StatisticalBehavior';
import MapStyleLayer from '../map/MapStyleLayer';

export function getRangeRings(ippLngLat: LngLatInput, behavior: BehaviorData | StatisticalBehavior) {
  const distanceLabels = ['25%', '50%', '75%', '95%'];
  const stats = behavior instanceof StatisticalBehavior
    ? behavior
    : new StatisticalBehavior(behavior);
  return stats.getDistanceProbabilities()
    .map((distance, d) => new RangeRing(ippLngLat, distance.value * 1000, distanceLabels[d]));
}

export function createRingsLayer(ippLngLat: LngLatInput, behavior: BehaviorData | StatisticalBehavior) {
  const stats = behavior instanceof StatisticalBehavior
    ? behavior
    : new StatisticalBehavior(behavior);
  const rings = getRangeRings(ippLngLat, stats);
  const ringFeatures = rings.map(ring => ring.getGeoJSON().data);
  return new MapStyleLayer({
    'id': 'rings',
    'type': 'line',
    'source': {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: ringFeatures,
      },
    },
    'layout': {},
    'paint': {
      'line-color': '#e25b2a',
      'line-width': 1.75,
      'line-opacity': 0.85,
    },
  });
}

export function createRingLabelsLayer(ippLngLat: LngLatInput, behavior: BehaviorData | StatisticalBehavior) {
  const rings = getRangeRings(ippLngLat, behavior);
  const labelFeatures = rings.map(ring => ({
    type: 'Feature',
    properties: {
      description: ring.getLabelText(),
      icon: 'circle',
    },
    geometry: {
      type: 'Point',
      coordinates: [ring.getLabelPosition().toJSON().lng, ring.getLabelPosition().toJSON().lat],
    },
  }));
  return new MapStyleLayer({
    'id': 'poi-labels',
    'type': 'symbol',
    'source': {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: labelFeatures,
      },
    },
    'layout': {
      'text-field': ['get', 'description'],
      'text-font': ['Open Sans Semibold', 'Arial Unicode MS Regular'],
      'text-size': 12,
      'text-letter-spacing': 0.02,
    },
    'paint': {
      'text-color': '#3a3632',
      'text-halo-color': 'rgba(255,255,255,0.9)',
      'text-halo-width': 1.5,
      'text-halo-blur': 0.5,
    },
  });
}

export function createDirectionLineLayer(ippLngLat: LngLatInput, directionLngLat: LngLatInput) {
  const ipp = new LngLat(ippLngLat).toJSON();
  const direction = new LngLat(directionLngLat).toJSON();

  return new MapStyleLayer({
    'type': 'line',
    'source': {
      type: 'geojson',
      data: {
        'type': 'Feature',
        'properties': {
          'name': 'Direction of Travel Line',
        },
        'geometry': {
          'type': 'LineString',
          'coordinates': [
            [ipp.lng, ipp.lat],
            [direction.lng, direction.lat],
          ],
        },
      },
    },
    'layout': {
      'line-cap': 'round',
    },
    'paint': {
      'line-color': '#6e6960',
      'line-width': 1.25,
      'line-opacity': 0.45,
      'line-dasharray': [0, 2.5],
    },
  });
}
type SectorPolygon = {
  type: 'Polygon';
  coordinates: number[][][];
};

interface ProbabilityCell {
  polygon: SectorPolygon;
  density: number;
  probability: number;
  intensity: number;
}

function buildSectorPolygon(
  centerLngLat: LngLatInput,
  innerRadius: number,
  outerRadius: number,
  startBearing: number,
  endBearing: number,
): SectorPolygon {
  const c = new LngLat(centerLngLat);
  const angleSpan = endBearing - startBearing;
  const isFullCircle = Math.abs(angleSpan) >= 360 - 1e-6;
  const numSamples = Math.max(8, Math.ceil(Math.abs(angleSpan) / 5));
  const step = angleSpan / numSamples;
  const outerPts: number[][] = [];
  for (let i = 0; i <= numSamples; i++) {
    const p = c.moveTo(startBearing + step * i, outerRadius);
    outerPts.push([p.lng, p.lat]);
  }
  if (isFullCircle) {
    if (innerRadius === 0) {
      return { type: 'Polygon', coordinates: [outerPts] };
    }
    const innerPts: number[][] = [];
    for (let i = numSamples; i >= 0; i--) {
      const p = c.moveTo(startBearing + step * i, innerRadius);
      innerPts.push([p.lng, p.lat]);
    }
    return { type: 'Polygon', coordinates: [outerPts, innerPts] };
  }
  if (innerRadius === 0) {
    const ring = [[c.lng, c.lat], ...outerPts, [c.lng, c.lat]];
    return { type: 'Polygon', coordinates: [ring] };
  }
  const innerPts: number[][] = [];
  for (let i = numSamples; i >= 0; i--) {
    const p = c.moveTo(startBearing + step * i, innerRadius);
    innerPts.push([p.lng, p.lat]);
  }
  const ring = [...outerPts, ...innerPts, outerPts[0]];
  return { type: 'Polygon', coordinates: [ring] };
}

function computeProbabilityCells(
  ippLngLat: LngLatInput,
  behavior: StatisticalBehavior,
): ProbabilityCell[] {
  const distances = behavior.getDistanceProbabilities().map(d => d.value * 1000);
  const cumDistProbs = [0.25, 0.50, 0.75, 0.95];
  const distBands = [
    { inner: 0, outer: distances[0], prob: cumDistProbs[0] },
    { inner: distances[0], outer: distances[1], prob: cumDistProbs[1] - cumDistProbs[0] },
    { inner: distances[1], outer: distances[2], prob: cumDistProbs[2] - cumDistProbs[1] },
    { inner: distances[2], outer: distances[3], prob: cumDistProbs[3] - cumDistProbs[2] },
  ];

  // Distance-only model: each ring band is spread uniformly around the IPP.
  // Reference density (innermost ring) anchors the color scale; denser cells
  // clip to 1.
  const refDensity = distances[0] > 0
    ? cumDistProbs[0] / (Math.PI * distances[0] * distances[0])
    : 0;
  const cells: ProbabilityCell[] = distBands.map(dist => {
    const area = Math.PI * (dist.outer * dist.outer - dist.inner * dist.inner);
    const density = area > 0 ? dist.prob / area : 0;
    const intensity = refDensity > 0 ? Math.min(1, Math.pow(density / refDensity, 0.25)) : 0;
    const polygon = buildSectorPolygon(ippLngLat, dist.inner, dist.outer, 0, 360);
    return { polygon, density, probability: dist.prob, intensity };
  });

  return cells;
}

export function createHeatmapLayer(
  ippLngLat: LngLatInput,
  behavior: BehaviorData | StatisticalBehavior,
) {
  const stats = behavior instanceof StatisticalBehavior
    ? behavior
    : new StatisticalBehavior(behavior);
  const cells = computeProbabilityCells(ippLngLat, stats);
  const features = cells.map(cell => ({
    type: 'Feature',
    properties: {
      name: 'Probability',
      density: cell.density,
      intensity: cell.intensity,
      probability: cell.probability,
    },
    geometry: cell.polygon,
  }));
  return new MapStyleLayer({
    id: 'probability-heatmap',
    type: 'fill',
    source: {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features,
      },
    },
    layout: {},
    paint: {
      'fill-color': [
        'interpolate',
        ['linear'],
        ['get', 'intensity'],
        0,    '#2c7bb6',
        0.25, '#abd9e9',
        0.5,  '#ffffbf',
        0.75, '#fdae61',
        1,    '#d7191c',
      ],
      'fill-opacity': [
        'interpolate',
        ['linear'],
        ['get', 'intensity'],
        0,   0.15,
        1,   0.6,
      ],
      'fill-outline-color': 'rgba(0,0,0,0)',
    },
  });
}
