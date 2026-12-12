import type * as MapboxGL from 'mapbox-gl';
import {
  createRingsLayer,
  createRingLabelsLayer,
  createDirectionLineLayer,
} from './geometry';
import type MapStyleLayer from '../map/MapStyleLayer';
import type { LatLng } from '../../utils/initialSetup';
import type { BehaviorData } from './StatisticalBehavior';

interface Layers {
  rings: MapStyleLayer | null;
  labels: MapStyleLayer | null;
  directionLine: MapStyleLayer | null;
}

/** The distance rings around the IPP and the line to the direction-of-travel arrow. */
export default class StatisticsVirtualLayer {
  map: MapboxGL.Map | null = null;
  layers: Layers = { rings: null, labels: null, directionLine: null };

  addTo(map: MapboxGL.Map) {
    this.map = map;
  }
  _removeLayer(key: keyof Layers) {
    const layer = this.layers[key];
    if (layer) {
      layer.remove();
      this.layers[key] = null;
    }
  }
  clear() {
    this._removeLayer('rings');
    this._removeLayer('directionLine');
    this._removeLayer('labels');
  }
  /** Draws the rings around `ipp`, and the line to `direction` if given. */
  render(ipp: LatLng | null, direction: LatLng | null, behavior: BehaviorData | null) {
    if (!this.map) return;
    this.clear();
    if (!ipp || !behavior) return;

    this.layers.rings = createRingsLayer(ipp, behavior);
    this.layers.rings.addTo(this.map);

    if (direction) {
      this.layers.directionLine = createDirectionLineLayer(ipp, direction);
      this.layers.directionLine.addTo(this.map);
    }

    this.layers.labels = createRingLabelsLayer(ipp, behavior);
    this.layers.labels.addTo(this.map);
  }
}
