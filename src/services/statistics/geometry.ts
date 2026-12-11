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
