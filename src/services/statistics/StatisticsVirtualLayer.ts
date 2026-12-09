import type * as MapboxGL from 'mapbox-gl';
import {
  createRingsLayer,
  createRingLabelsLayer,
  createDirectionLineLayer,
  createHeatmapLayer,
} from './geometry';
import type MapStyleLayer from '../map/MapStyleLayer';
import type MapMarker from '../map/MapMarker';
import type { BehaviorData } from './StatisticalBehavior';

interface Layers {
  heatmap: MapStyleLayer | null;
  rings: MapStyleLayer | null;
  labels: MapStyleLayer | null;
  directionLine: MapStyleLayer | null;
}

export default class StatisticsVirtualLayer {
  map: MapboxGL.Map | null;
  layers: Layers;
  ipp: MapMarker | null;
  destination: MapMarker | null;
  behavior: BehaviorData | null;
  heatmapVisible = true;

  constructor() {
    this.map = null;
    this.layers = {
      heatmap: null,
      rings: null,
      labels: null,
      directionLine: null,
    };
    this.ipp = null;
    this.destination = null;
    this.behavior = null;
  }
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
  _render() {
    if (!this.map) return;
    this._removeLayer('heatmap');
    this._removeLayer('rings');
    this._removeLayer('directionLine');
    this._removeLayer('labels');

    if (!this.ipp || !this.behavior) return;

    const ippLngLat = this.ipp.getLngLat();
    const destLngLat = this.destination ? this.destination.getLngLat() : null;

    if (this.heatmapVisible) {
      this.layers.heatmap = createHeatmapLayer(ippLngLat, this.behavior);
      this.layers.heatmap.addTo(this.map);
    } else {
      // Without the heatmap fill the band edges disappear, so draw the
      // distance rings as lines on top of whatever replaced it (a simulation).
      this.layers.rings = createRingsLayer(ippLngLat, this.behavior);
      this.layers.rings.addTo(this.map);
    }

    if (destLngLat) {
      this.layers.directionLine = createDirectionLineLayer(ippLngLat, destLngLat);
      this.layers.directionLine.addTo(this.map);
    }

    this.layers.labels = createRingLabelsLayer(ippLngLat, this.behavior);
    this.layers.labels.addTo(this.map);
  }
  /**
   * Swap the ring heatmap fill for plain ring lines, e.g. while a simulation
   * result is shown. The distance rings and their labels stay visible.
   */
  setHeatmapVisible(visible: boolean) {
    if (this.heatmapVisible === visible) return;
    this.heatmapVisible = visible;
    this._render();
  }
  clearRings = () => {
    this.ipp = null;
    this.destination = null;
    this.behavior = null;
    this._render();
  };
  clearDirection = () => {
    this.destination = null;
    this._render();
  };
  drawRings = (ipp: MapMarker, behavior: BehaviorData) => {
    this.ipp = ipp;
    this.destination = null;
    this.behavior = behavior;
    this._render();
  };
  drawDirection(ipp: MapMarker, destination: MapMarker, behavior: BehaviorData) {
    this.ipp = ipp;
    this.destination = destination;
    this.behavior = behavior;
    this._render();
  }
}
