import { describe, expect, it } from "vitest";
import {
  addObject,
  createMarker,
  designateIpp,
  designationsOf,
  emptyMapObjects,
  getIppPoint,
  getTravelBearing,
  getTravelPoint,
  loadMapObjects,
  nextMarkerName,
  placeIpp,
  removeObject,
  saveMapObjects,
  setTravel,
  updateObject,
  type MapObjectsState,
} from "./mapObjects";

const A = { lat: 37.7, lng: -119.3 };
const NORTH = { lat: 37.8, lng: -119.3 };
const EAST = { lat: 37.7, lng: -119.2 };

function withMarkers(...points: { lat: number; lng: number }[]) {
  let state = emptyMapObjects();
  const ids: string[] = [];
  for (const lngLat of points) {
    const marker = createMarker(state, { lngLat });
    ids.push(marker.id);
    state = addObject(state, marker);
  }
  return { state, ids };
}

describe("markers", () => {
  it("names new markers after the highest default number", () => {
    const { state } = withMarkers(A, A);
    expect(state.objects.map((o) => o.name)).toEqual(["Marker 1", "Marker 2"]);
    const renamed = updateObject(state, state.objects[0].id, { name: "Trailhead" });
    expect(nextMarkerName(renamed)).toBe("Marker 3");
  });

  it("keeps the name when an update gives a blank one, and drops blank notes", () => {
    const { state, ids } = withMarkers(A);
    let next = updateObject(state, ids[0], { name: "  ", notes: "car" });
    expect(next.objects[0].name).toBe("Marker 1");
    expect(next.objects[0].notes).toBe("car");
    next = updateObject(next, ids[0], { notes: "" });
    expect(next.objects[0]).not.toHaveProperty("notes");
  });

  it("returns the same state when nothing matches", () => {
    const { state } = withMarkers(A);
    expect(updateObject(state, "nope", { name: "x" })).toBe(state);
    expect(removeObject(state, "nope")).toBe(state);
  });
});

describe("the IPP", () => {
  it("placeIpp adds an IPP marker, then moves it", () => {
    let state = placeIpp(emptyMapObjects(), A);
    expect(state.objects).toHaveLength(1);
    expect(state.objects[0].name).toBe("IPP");
    expect(getIppPoint(state)).toEqual(A);
    state = placeIpp(state, NORTH);
    expect(state.objects).toHaveLength(1);
    expect(getIppPoint(state)).toEqual(NORTH);
  });

  it("can be designated on any marker, leaving the old one as a plain marker", () => {
    const { state: base, ids } = withMarkers(A, NORTH);
    let state = designateIpp(base, ids[0]);
    state = designateIpp(state, ids[1]);
    expect(state.ippId).toBe(ids[1]);
    expect(state.objects).toHaveLength(2);
    expect(designationsOf(state, ids[0])).toEqual([]);
  });

  it("removing it removes the direction of travel", () => {
    const { state: base, ids } = withMarkers(A);
    const state = setTravel(designateIpp(base, ids[0]), { kind: "bearing", bearing: 90 });
    const next = removeObject(state, ids[0]);
    expect(next.ippId).toBeNull();
    expect(next.travel).toBeNull();
  });
});

describe("the direction of travel", () => {
  function setup(): { state: MapObjectsState; ids: string[] } {
    const { state, ids } = withMarkers(A, NORTH, EAST);
    return { state: designateIpp(state, ids[0]), ids };
  }

  it("normalizes a bearing", () => {
    const state = setTravel(setup().state, { kind: "bearing", bearing: -90 });
    expect(getTravelBearing(state)).toBe(270);
  });

  it("follows the marker it heads toward", () => {
    const { state: base, ids } = setup();
    let state = setTravel(base, { kind: "toward", markerId: ids[1] });
    expect(getTravelBearing(state)).toBeCloseTo(0, 0);
    expect(designationsOf(state, ids[1])).toEqual(["travel"]);
    state = updateObject(state, ids[1], { lngLat: EAST });
    expect(getTravelBearing(state)).toBeCloseTo(90, 0);
  });

  it("puts the arrow on the 50% ring", () => {
    const state = setTravel(setup().state, { kind: "bearing", bearing: 0 });
    const point = getTravelPoint(state, [0.5, 2, 5, 10])!;
    // 2 km north is about 0.018° of latitude.
    expect(point.lat - A.lat).toBeCloseTo(0.018, 3);
    expect(point.lng).toBeCloseTo(A.lng, 6);
  });

  it("can't head toward the IPP or a missing marker", () => {
    const { state, ids } = setup();
    expect(setTravel(state, { kind: "toward", markerId: ids[0] })).toBe(state);
    expect(setTravel(state, { kind: "toward", markerId: "nope" })).toBe(state);
  });

  it("is cleared when its target is removed", () => {
    const { state: base, ids } = setup();
    const state = removeObject(setTravel(base, { kind: "toward", markerId: ids[1] }), ids[1]);
    expect(state.travel).toBeNull();
    expect(state.ippId).toBe(ids[0]);
  });

  it("becomes a fixed bearing when its target is made the IPP", () => {
    const { state: base, ids } = setup();
    const state = designateIpp(setTravel(base, { kind: "toward", markerId: ids[1] }), ids[1]);
    expect(state.ippId).toBe(ids[1]);
    expect(state.travel?.kind).toBe("bearing");
  });
});

describe("saving and loading", () => {
  it("round-trips", () => {
    const { state: base, ids } = withMarkers(A, NORTH);
    const state = setTravel(designateIpp(base, ids[0]), { kind: "toward", markerId: ids[1] });
    const loaded = loadMapObjects(JSON.parse(JSON.stringify(saveMapObjects(state))));
    expect(loaded).toEqual(state);
  });

  it("opens older projects' IPP and direction points as an IPP marker and a bearing", () => {
    const state = loadMapObjects({ ipp: A, direction: EAST });
    expect(state.objects).toHaveLength(1);
    expect(getIppPoint(state)).toEqual(A);
    expect(state.travel?.kind).toBe("bearing");
    expect(getTravelBearing(state)).toBeCloseTo(90, 0);
  });

  it("drops designations that point at missing objects", () => {
    const state = loadMapObjects({ objects: [], ippId: "gone", travel: { kind: "bearing", bearing: 10 } });
    expect(state).toEqual(emptyMapObjects());
  });
});
