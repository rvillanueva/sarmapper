import { v4 as uuid } from "uuid";
import { bearingBetween, getDirectionPoint, normalizeBearing, type LatLng } from "../utils/initialSetup";

/**
 * Objects the planner (or the assistant) puts on the map. Markers are the only
 * kind so far; lines, areas and clues will join the `MapObject` union, each
 * with its own `type`, and the list, store and exports handle them by type.
 *
 * The search's setup points at objects rather than owning its own markers:
 * one marker is designated the initial planning point (IPP / LKP), and the
 * direction of travel is a bearing from it or a heading toward another marker.
 */

export type MapObjectType = "marker";

interface MapObjectBase {
  id: string;
  type: MapObjectType;
  name: string;
  notes?: string;
  createdAt: number;
}

/** A single point: a waypoint in GPX, a placemark in KML. */
export interface MarkerObject extends MapObjectBase {
  type: "marker";
  lngLat: LatLng;
}

export type MapObject = MarkerObject;

/** Which way the subject was heading from the IPP. */
export type TravelDirection =
  | { kind: "bearing"; bearing: number }
  | { kind: "toward"; markerId: string };

export interface MapObjectsState {
  objects: MapObject[];
  /** The marker designated as the initial planning point (IPP / LKP). */
  ippId: string | null;
  travel: TravelDirection | null;
}

export type Designation = "ipp" | "travel";

export const DESIGNATION_LABELS: Record<Designation, string> = {
  ipp: "IPP / LKP",
  travel: "Heading toward",
};

export const emptyMapObjects = (): MapObjectsState => ({ objects: [], ippId: null, travel: null });

const plain = (p: LatLng): LatLng => ({ lat: p.lat, lng: p.lng });

export function getObject(state: MapObjectsState, id: string | null | undefined): MapObject | null {
  if (!id) return null;
  return state.objects.find((o) => o.id === id) ?? null;
}

export function getMarker(state: MapObjectsState, id: string | null | undefined): MarkerObject | null {
  const object = getObject(state, id);
  return object?.type === "marker" ? object : null;
}

export const getIppMarker = (state: MapObjectsState) => getMarker(state, state.ippId);

export function getIppPoint(state: MapObjectsState): LatLng | null {
  const ipp = getIppMarker(state);
  return ipp ? plain(ipp.lngLat) : null;
}

/** The marker the subject was heading toward, if the direction of travel names one. */
export function getTravelTarget(state: MapObjectsState): MarkerObject | null {
  return state.travel?.kind === "toward" ? getMarker(state, state.travel.markerId) : null;
}

/** The direction of travel as a compass bearing from the IPP, or null if none is set. */
export function getTravelBearing(state: MapObjectsState, ipp = getIppPoint(state)): number | null {
  const travel = state.travel;
  if (!ipp || !travel) return null;
  if (travel.kind === "bearing") return normalizeBearing(travel.bearing);
  const target = getMarker(state, travel.markerId);
  return target ? bearingBetween(ipp, target.lngLat) : null;
}

/**
 * Where the direction-of-travel arrow sits: on the 50% distance ring along
 * the bearing. The simulation and exports read the heading from it.
 */
export function getTravelPoint(
  state: MapObjectsState,
  distancesKm: number[] | undefined,
  ipp = getIppPoint(state),
): LatLng | null {
  const bearing = getTravelBearing(state, ipp);
  if (!ipp || bearing === null) return null;
  return getDirectionPoint(ipp, bearing, distancesKm);
}

export function designationsOf(state: MapObjectsState, id: string): Designation[] {
  const out: Designation[] = [];
  if (state.ippId === id) out.push("ipp");
  if (state.travel?.kind === "toward" && state.travel.markerId === id) out.push("travel");
  return out;
}

/** "Marker 3": the next number not already used by a default name. */
export function nextMarkerName(state: MapObjectsState): string {
  let max = 0;
  for (const o of state.objects) {
    const m = /^Marker (\d+)$/.exec(o.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Marker ${max + 1}`;
}

export function createMarker(
  state: MapObjectsState,
  { lngLat, name, notes }: { lngLat: LatLng; name?: string; notes?: string },
): MarkerObject {
  return {
    id: uuid(),
    type: "marker",
    name: name?.trim() || nextMarkerName(state),
    ...(notes?.trim() ? { notes: notes.trim() } : {}),
    lngLat: plain(lngLat),
    createdAt: Date.now(),
  };
}

// State transitions. Each returns a new state, leaving its input untouched.

export function addObject(state: MapObjectsState, object: MapObject): MapObjectsState {
  return { ...state, objects: [...state.objects, object] };
}

type ObjectPatch = Partial<Pick<MarkerObject, "name" | "notes" | "lngLat">>;

export function updateObject(state: MapObjectsState, id: string, patch: ObjectPatch): MapObjectsState {
  let changed = false;
  const objects = state.objects.map((o) => {
    if (o.id !== id) return o;
    changed = true;
    const next = { ...o, ...patch };
    if (patch.lngLat) next.lngLat = plain(patch.lngLat);
    if (patch.name !== undefined) next.name = patch.name.trim() || o.name;
    if (patch.notes !== undefined && !patch.notes.trim()) delete next.notes;
    return next;
  });
  return changed ? { ...state, objects } : state;
}

/** Removes an object and any designation that pointed at it. */
export function removeObject(state: MapObjectsState, id: string): MapObjectsState {
  if (!getObject(state, id)) return state;
  const ippRemoved = state.ippId === id;
  const targetRemoved = state.travel?.kind === "toward" && state.travel.markerId === id;
  return {
    objects: state.objects.filter((o) => o.id !== id),
    ippId: ippRemoved ? null : state.ippId,
    // The heading is relative to the IPP, so it goes with it.
    travel: ippRemoved || targetRemoved ? null : state.travel,
  };
}

/**
 * Designates a marker as the IPP (or clears the designation with null). A
 * marker can't be both the IPP and the place the subject was heading toward,
 * so that heading is turned into a fixed bearing from the old IPP, or dropped.
 */
export function designateIpp(state: MapObjectsState, id: string | null): MapObjectsState {
  if (id !== null && !getMarker(state, id)) return state;
  if (id === null) return { ...state, ippId: null, travel: null };
  let travel = state.travel;
  if (travel?.kind === "toward" && travel.markerId === id) {
    const bearing = getTravelBearing(state);
    travel = bearing === null ? null : { kind: "bearing", bearing };
  }
  return { ...state, ippId: id, travel };
}

export function setTravel(state: MapObjectsState, travel: TravelDirection | null): MapObjectsState {
  if (travel?.kind === "toward") {
    if (!getMarker(state, travel.markerId) || travel.markerId === state.ippId) return state;
  }
  if (travel?.kind === "bearing") travel = { kind: "bearing", bearing: normalizeBearing(travel.bearing) };
  return { ...state, travel };
}

/**
 * Puts the IPP at a point: moves the designated marker, or adds an "IPP"
 * marker and designates it.
 */
export function placeIpp(state: MapObjectsState, lngLat: LatLng): MapObjectsState {
  const ipp = getIppMarker(state);
  if (ipp) return updateObject(state, ipp.id, { lngLat });
  const marker = createMarker(state, { lngLat, name: "IPP" });
  return designateIpp(addObject(state, marker), marker.id);
}

// Saved form. Older projects stored the IPP and the direction arrow as bare
// points (`ipp`, `direction`); they open as an IPP marker and a bearing.

export interface SavedMapObjects {
  objects?: MapObject[];
  ippId?: string | null;
  travel?: TravelDirection | null;
  /** Legacy: the IPP's position. */
  ipp?: LatLng;
  /** Legacy: the direction-of-travel arrow's position. */
  direction?: LatLng;
}

const isLatLng = (p: unknown): p is LatLng =>
  typeof p === "object" &&
  p !== null &&
  Number.isFinite((p as LatLng).lat) &&
  Number.isFinite((p as LatLng).lng);

export function loadMapObjects(saved: SavedMapObjects | undefined): MapObjectsState {
  if (!saved) return emptyMapObjects();
  if (Array.isArray(saved.objects)) {
    const objects = saved.objects.filter((o) => o?.type === "marker" && isLatLng(o.lngLat) && o.id);
    let state: MapObjectsState = { objects, ippId: null, travel: null };
    state = designateIpp(state, saved.ippId ?? null);
    return state.ippId ? setTravel(state, saved.travel ?? null) : state;
  }
  let state = emptyMapObjects();
  if (isLatLng(saved.ipp)) {
    state = placeIpp(state, saved.ipp);
    if (isLatLng(saved.direction)) {
      state = setTravel(state, { kind: "bearing", bearing: bearingBetween(saved.ipp, saved.direction) });
    }
  }
  return state;
}

export function saveMapObjects(state: MapObjectsState): Required<Pick<SavedMapObjects, "objects" | "ippId" | "travel">> {
  return { objects: state.objects, ippId: state.ippId, travel: state.travel };
}
