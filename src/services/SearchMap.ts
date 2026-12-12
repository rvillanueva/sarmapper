import mapboxgl from './mapboxgl';
import LngLat, { type LngLatInput } from '../services/LngLat';
import DestinationMarker from '../services/DestinationMarker';
import MapboxGeocoder from '@mapbox/mapbox-gl-geocoder';
import '@mapbox/mapbox-gl-geocoder/dist/mapbox-gl-geocoder.css';
import StatisticsVirtualLayer from './statistics/StatisticsVirtualLayer';
import SimulationLayer from './simulation/SimulationLayer';
import EventEmitter from 'events';
import { useAppStore } from '../store/appStore';
import { DEFAULT_MAP_STYLE } from './map/mapStyles';
import MapMarker from './map/MapMarker';
import {
  designationsOf,
  getIppPoint,
  getTravelPoint,
  getTravelTarget,
  type MapObjectsState,
  type MarkerObject,
} from './mapObjects';
import { bearingBetween, getDirectionPoint, type LatLng } from '../utils/initialSetup';
import type StatisticalBehavior from './statistics/StatisticalBehavior';

/** A marker object drawn on the map, with the element its label lives in. */
interface DrawnMarker {
  marker: MapMarker;
  label: HTMLElement;
  /** Set while the marker is dragged, so a click at the end isn't a select. */
  dragged: boolean;
}

/**
 * The search map. Map objects and the search setup live in the app store;
 * this draws them (markers, the direction-of-travel arrow, the distance
 * rings) and writes drags back to the store.
 */
export default class SearchMap extends EventEmitter {
  map: mapboxgl.Map | null;
  statsLayer: StatisticsVirtualLayer;
  simulationLayer: SimulationLayer;
  behavior?: StatisticalBehavior;
  isLoaded = false;
  _touchActive = false;
  _contextmenuEmittedDuringTouch = false;
  /** Drawn marker objects by object id. */
  _markers = new Map<string, DrawnMarker>();
  /** The direction-of-travel arrow: a handle on the 50% ring, not an object. */
  _arrow: MapMarker | null = null;
  /** The object being dragged; rings aren't redrawn until it's dropped. */
  _dragging: string | null = null;
  /** The object highlighted on the map, as selected in the objects panel. */
  _selectedId: string | null = null;

  /**
   * A map control left of the place search, for React to render into (the
   * export button). Created when the map loads.
   */
  controlSlot: HTMLDivElement | null = null;

  constructor() {
    super();
    this.map = null;
    this.statsLayer = new StatisticsVirtualLayer();
    this.simulationLayer = new SimulationLayer();
  }
  load(containerId: string, lngLat: LngLatInput) {
    this.map = new mapboxgl.Map({
      container: containerId,
      style: DEFAULT_MAP_STYLE.url,
      center: new LngLat(lngLat).toJSON(),
      zoom: 10,
    });
    this.map.addControl(new mapboxgl.NavigationControl(), 'top-left');
    // Top-right controls sit in a row (App.css), so this slot comes first,
    // left of the place search.
    const slot = document.createElement('div');
    slot.className = 'mapboxgl-ctrl map-control-slot';
    this.controlSlot = slot;
    this.map.addControl({ onAdd: () => slot, onRemove: () => slot.remove() }, 'top-right');
    this.map.addControl(new MapboxGeocoder({
      accessToken: mapboxgl.accessToken,
      mapboxgl: mapboxgl,
    }) as unknown as mapboxgl.IControl);
    this.map.on('load', data => {
      this.isLoaded = true;
      this._sync();
      useAppStore.subscribe((state, prev) => {
        if (
          state.objects !== prev.objects ||
          state.ippId !== prev.ippId ||
          state.travel !== prev.travel ||
          state.behavior !== prev.behavior
        ) {
          this._sync();
        }
      });
      this.emit('load', data);
    });
    this.map.on('move', data => this.emit('move', data));
    this.map.on('contextmenu', evt => {
      if (evt.originalEvent && typeof evt.originalEvent.preventDefault === 'function') {
        evt.originalEvent.preventDefault();
      }
      // Android Chrome fires a native contextmenu during a long-press touch in addition
      // to our custom long-press timer. Dedupe so only one emission reaches listeners.
      if(this._touchActive) {
        if(this._contextmenuEmittedDuringTouch) return;
        this._contextmenuEmittedDuringTouch = true;
      }
      this.emit('contextmenu', { lngLat: evt.lngLat, point: evt.point, originalEvent: evt.originalEvent });
    });
    this._attachLongPressHandler();
    this.statsLayer.addTo(this.map);
    this.simulationLayer.addTo(this.map);
  }
  _attachLongPressHandler() {
    if (!this.map) return;
    const container = this.map.getContainer();
    let pressTimer: ReturnType<typeof setTimeout> | null = null;
    let pressStart: { x: number; y: number } | null = null;
    const cancel = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
      pressStart = null;
      this._touchActive = false;
      this._contextmenuEmittedDuringTouch = false;
    };
    const isOnInteractive = (target: EventTarget | null) => {
      if (!target || !(target instanceof Element)) return false;
      return Boolean(target.closest('.mapboxgl-marker, .mapboxgl-ctrl, .mapboxgl-popup, .sar-map-context-menu'));
    };
    container.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { cancel(); return; }
      if (isOnInteractive(e.target)) return;
      const t = e.touches[0];
      this._touchActive = true;
      this._contextmenuEmittedDuringTouch = false;
      pressStart = { x: t.clientX, y: t.clientY };
      pressTimer = setTimeout(() => {
        pressTimer = null;
        if (!pressStart || !this.map) return;
        if (this._contextmenuEmittedDuringTouch) return;
        this._contextmenuEmittedDuringTouch = true;
        const rect = container.getBoundingClientRect();
        const point = { x: pressStart.x - rect.left, y: pressStart.y - rect.top };
        const lngLat = this.map.unproject([point.x, point.y]);
        this.emit('contextmenu', { lngLat, point, originalEvent: e });
      }, 500);
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (!pressTimer || !pressStart) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - pressStart.x, t.clientY - pressStart.y) > 10) cancel();
    }, { passive: true });
    container.addEventListener('touchend', cancel);
    container.addEventListener('touchcancel', cancel);
  }
  /** Runs `fn` now if the map has loaded, otherwise once it does. */
  whenLoaded(fn: () => void) {
    if (this.isLoaded) fn();
    else this.once('load', fn);
  }
  resize() {
    if (this.map) this.map.resize();
  }
  // Drawing the map objects.

  /** Brings the drawn markers, arrow and rings in line with the store. */
  _sync = () => {
    if (!this.map) return;
    const state = useAppStore.getState();
    const seen = new Set<string>();
    for (const object of state.objects) {
      if (object.type !== 'marker') continue;
      seen.add(object.id);
      this._drawMarker(object, state);
    }
    for (const [id, drawn] of this._markers) {
      if (!seen.has(id)) {
        drawn.marker.remove();
        this._markers.delete(id);
      }
    }
    this._drawArrow(getIppPoint(state), getTravelPoint(state, state.behavior?.distances));
    if (!this._dragging) this._drawRings();
  };

  _drawMarker(object: MarkerObject, state: MapObjectsState) {
    let drawn = this._markers.get(object.id);
    if (!drawn) {
      drawn = this._createMarker(object.id, object.lngLat);
      this._markers.set(object.id, drawn);
    }
    const designations = designationsOf(state, object.id);
    const el = drawn.marker.el;
    el.classList.toggle('ipp-marker', designations.includes('ipp'));
    el.classList.toggle('travel-target', designations.includes('travel'));
    el.classList.toggle('is-selected', this._selectedId === object.id);
    el.setAttribute('aria-label', object.name);
    drawn.label.textContent = object.name;
    if (this._dragging !== object.id) drawn.marker.setLngLat(object.lngLat);
  }

  _createMarker(id: string, lngLat: LatLng): DrawnMarker {
    const marker = new MapMarker({ id, className: 'object-marker', draggable: true });
    // Mapbox needs a position before the marker is added.
    marker.setLngLat(lngLat);
    const label = document.createElement('span');
    label.className = 'object-marker-label';
    marker.el.appendChild(label);
    const drawn: DrawnMarker = { marker, label, dragged: false };
    marker.on('dragstart', () => {
      this._dragging = id;
      drawn.dragged = true;
      this.emit('marker:dragstart');
      // The rings and the direction line follow the IPP and the place the
      // subject was heading toward; they're redrawn once it's dropped.
      if (this._affectsRings(id)) this.statsLayer.clear();
    });
    marker.on('drag', () => {
      if (this._affectsRings(id)) this._drawArrow(...this._livePoints());
    });
    marker.on('dragend', () => {
      this._dragging = null;
      useAppStore.getState().updateObject(id, { lngLat: plain(marker.getLngLat()) });
      this._drawRings();
      this.emit('marker:dragend');
      // A click fires after the drop; let it through on the next one.
      setTimeout(() => (drawn.dragged = false), 0);
    });
    marker.el.addEventListener('click', (evt) => {
      evt.stopPropagation();
      if (!drawn.dragged) this.emit('object:click', id);
    });
    if (this.map) marker.addTo(this.map);
    return drawn;
  }

  _affectsRings(id: string) {
    const state = useAppStore.getState();
    return state.ippId === id || getTravelTarget(state)?.id === id;
  }

  /** The IPP and arrow positions, read from a marker that's being dragged. */
  _livePoints(): [LatLng | null, LatLng | null] {
    const state = useAppStore.getState();
    const live = (id: string | undefined) => {
      const drawn = id ? this._markers.get(id) : undefined;
      return drawn ? plain(drawn.marker.getLngLat()) : null;
    };
    const ipp = live(state.ippId ?? undefined);
    if (!ipp || !state.travel) return [ipp, null];
    const target = getTravelTarget(state);
    const bearing =
      state.travel.kind === 'bearing'
        ? state.travel.bearing
        : target
          ? bearingBetween(ipp, live(target.id) ?? target.lngLat)
          : null;
    if (bearing === null) return [ipp, null];
    return [ipp, getDirectionPoint(ipp, bearing, state.behavior?.distances)];
  }

  _drawArrow(ipp: LatLng | null, point: LatLng | null) {
    if (!ipp || !point) {
      this._arrow?.remove();
      this._arrow = null;
      return;
    }
    if (!this._arrow) {
      const arrow = new DestinationMarker({});
      arrow.el.setAttribute('aria-label', 'Direction of travel');
      arrow.on('dragstart', () => {
        this._dragging = 'arrow';
        this.emit('marker:dragstart');
        this.statsLayer.clear();
      });
      arrow.on('drag', () => {
        const ippNow = getIppPoint(useAppStore.getState());
        if (ippNow) arrow.setRotation(bearingBetween(ippNow, arrow.getLngLat()));
      });
      arrow.on('dragend', () => {
        this._dragging = null;
        this.setTravelToward(arrow.getLngLat());
        // The store may not change (same bearing): put the arrow back on the ring.
        this._sync();
        this.emit('marker:dragend');
      });
      this._arrow = arrow;
      arrow.setLngLat(point);
      if (this.map) arrow.addTo(this.map);
    }
    if (this._dragging !== 'arrow') this._arrow.setLngLat(point);
    this._arrow.setRotation(bearingBetween(ipp, point));
  }

  _drawRings() {
    const state = useAppStore.getState();
    const ipp = getIppPoint(state);
    const direction = getTravelPoint(state, state.behavior?.distances);
    this.statsLayer.render(ipp, direction, state.behavior);
  }

  setSelectedObject(id: string | null) {
    this._selectedId = id;
    for (const [markerId, drawn] of this._markers) {
      drawn.marker.el.classList.toggle('is-selected', markerId === id);
    }
  }

  // Changing the search setup. These write to the store, which redraws.

  /** Moves the IPP marker to a point, adding one if there's none. */
  setIPPMarker = (lngLat: LngLatInput) => {
    useAppStore.getState().placeIpp(new LngLat(lngLat).toJSON());
  };
  /** Removes the IPP marker, and with it the rings and the direction of travel. */
  clearIPPMarker = () => {
    const { ippId, removeObject } = useAppStore.getState();
    if (ippId) removeObject(ippId);
  };
  /** Sets the direction of travel to the bearing from the IPP to a point. */
  setTravelToward = (lngLat: LngLatInput) => {
    const ipp = getIppPoint(useAppStore.getState());
    if (!ipp) return;
    useAppStore.getState().setTravel({ kind: 'bearing', bearing: bearingBetween(ipp, new LngLat(lngLat).toJSON()) });
  };
  clearTravel = () => {
    useAppStore.getState().setTravel(null);
  };
  flyTo = (lngLat: LngLatInput) => {
    const next = new LngLat(lngLat);
    if (this.map) {
      this.map.flyTo({
        center: next.toJSON(),
      });
    }
    useAppStore.getState().setMapCenter(next.toJSON());
  };
  getLngLat() {
    if (this.map) return this.map.getCenter();
  }
  setBehavior(behavior: StatisticalBehavior) {
    this.behavior = behavior;
    // The store change redraws the rings and moves the arrow to the new 50% ring.
    useAppStore.getState().setBehavior(behavior.toJSON());
  }
  setMapStyle = (styleUrl: string) => {
    if (!this.map) return;
    this.map.once('style.load', () => {
      this._drawRings();
      this.simulationLayer.render();
    });
    this.map.setStyle(styleUrl);
  };
}

const plain = (p: { lng: number; lat: number }): LatLng => ({ lng: p.lng, lat: p.lat });
