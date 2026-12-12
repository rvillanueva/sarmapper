import { create } from "zustand";
import * as MO from "../services/mapObjects";
import type { LatLng } from "../utils/initialSetup";

type Transition<A extends unknown[]> = (...args: A) => void;

interface AppState extends MO.MapObjectsState {
  behavior: any | null;
  mapCenter: any | null;

  /** Replaces every map object, e.g. when a project opens. */
  loadMapObjects: (state: MO.MapObjectsState) => void;
  /** Adds a marker and returns its id. */
  addMarker: (input: { lngLat: LatLng; name?: string; notes?: string }) => string;
  updateObject: Transition<[id: string, patch: Parameters<typeof MO.updateObject>[2]]>;
  removeObject: Transition<[id: string]>;
  designateIpp: Transition<[id: string | null]>;
  setTravel: Transition<[travel: MO.TravelDirection | null]>;
  /** Moves the IPP marker, or adds one, to a point. */
  placeIpp: Transition<[lngLat: LatLng]>;

  setBehavior: (behavior: any) => void;
  setMapCenter: (lngLat: any) => void;
}

const pick = (s: MO.MapObjectsState): MO.MapObjectsState => ({
  objects: s.objects,
  ippId: s.ippId,
  travel: s.travel,
});

export const useAppStore = create<AppState>((set, get) => {
  /** Applies a pure transition from `mapObjects` to the store. */
  const apply = <A extends unknown[]>(fn: (state: MO.MapObjectsState, ...args: A) => MO.MapObjectsState) =>
    (...args: A) => {
      const before = pick(get());
      const after = fn(before, ...args);
      if (after !== before) set(after);
    };

  return {
    ...MO.emptyMapObjects(),
    behavior: null,
    mapCenter: null,

    loadMapObjects: (state) => set(pick(state)),
    addMarker: (input) => {
      const marker = MO.createMarker(pick(get()), input);
      set(MO.addObject(pick(get()), marker));
      return marker.id;
    },
    updateObject: apply(MO.updateObject),
    removeObject: apply(MO.removeObject),
    designateIpp: apply(MO.designateIpp),
    setTravel: apply(MO.setTravel),
    placeIpp: apply(MO.placeIpp),

    setBehavior: (behavior) => set({ behavior }),
    setMapCenter: (lngLat) => set({ mapCenter: lngLat }),
  };
});

// Selectors for what the rest of the app reads from the map objects.

export const selectIpp = (s: AppState) => MO.getIppPoint(s);
export const selectTravelBearing = (s: AppState) => MO.getTravelBearing(s);
/** The direction-of-travel arrow's position, on the 50% ring. */
export const selectTravelPoint = (s: AppState) => MO.getTravelPoint(s, s.behavior?.distances);
