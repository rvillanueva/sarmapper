import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("js-file-download", () => ({
  default: vi.fn(),
}));

import fileDownload from "js-file-download";
import { toGeoJSON, downloadGPX, downloadKML } from "./downloadActions";
import { useAppStore } from "../store/appStore";
import { getTravelPoint, type MapObjectsState } from "../services/mapObjects";

const ippLngLat = { lng: -122.4194, lat: 37.7749 };

const behavior = {
  _id: "hiker__temperate__mtn",
  n: 100,
  hierarchy: ["hiker", "temperate", "mtn"],
  distances: [0.3, 1.5, 5.5, 9.9],
};

function makeState(includeDirection = false): MapObjectsState {
  return {
    objects: [{ id: "a", type: "marker", name: "IPP", lngLat: ippLngLat, createdAt: 0 }],
    ippId: "a",
    travel: includeDirection ? { kind: "bearing", bearing: 90 } : null,
  };
}

const isLine = (f: any) => f.geometry.type === "LineString";

describe("toGeoJSON", () => {
  it("returns a FeatureCollection with one ring per distance probability", () => {
    const result = toGeoJSON(makeState(false), behavior);
    expect(result.type).toBe("FeatureCollection");
    // 4 distances (25/50/75/95) -> 4 ring LineStrings
    expect(result.features.filter(isLine)).toHaveLength(4);
    result.features.filter(isLine).forEach((feature: any) => {
      expect(feature.type).toBe("Feature");
      expect(feature.geometry.type).toBe("LineString");
      // The ring has 37 points (36 segments + closing point)
      expect(feature.geometry.coordinates).toHaveLength(37);
      // Each coordinate should be [lng, lat]
      feature.geometry.coordinates.forEach((coord: [number, number]) => {
        expect(coord).toHaveLength(2);
        expect(typeof coord[0]).toBe("number");
        expect(typeof coord[1]).toBe("number");
      });
      expect(feature.properties.name).toMatch(/\d+%\s-\s[\d.]+km/);
    });
  });

  it("adds a direction line when a direction marker is set", () => {
    const withDir = toGeoJSON(makeState(true), behavior);
    const withoutDir = toGeoJSON(makeState(false), behavior);
    // Should have more features when a direction is set.
    expect(withDir.features.length).toBeGreaterThan(withoutDir.features.length);
    expect(
      withDir.features.some((f: any) => f.properties?.name === "Dispersion"),
    ).toBe(false);
    const directionFeature = withDir.features.find(
      (f: any) =>
        f.properties && f.properties.name === "Direction of Travel Line",
    );
    expect(directionFeature).toBeDefined();
    expect(directionFeature?.geometry.type).toBe("LineString");
    // From the IPP to the arrow on the 50% ring.
    const arrow = getTravelPoint(makeState(true), behavior.distances)!;
    expect(directionFeature?.geometry.coordinates).toEqual([
      [ippLngLat.lng, ippLngLat.lat],
      [arrow.lng, arrow.lat],
    ]);
  });

  it("exports markers as named points, marking the IPP", () => {
    const state = makeState(false);
    state.objects.push({
      id: "b",
      type: "marker",
      name: "Trailhead",
      notes: "Car found here",
      lngLat: { lng: -122.41, lat: 37.77 },
      createdAt: 0,
    });
    state.objects[0].name = "Camp";
    const points = toGeoJSON(state, behavior).features.filter((f: any) => f.geometry.type === "Point");
    expect(points.map((p: any) => p.properties.name)).toEqual(["Camp (IPP)", "Trailhead"]);
    expect(points[1].properties.desc).toBe("Car found here");
    expect(points[1].geometry.coordinates).toEqual([-122.41, 37.77]);
  });

  it("exports markers without rings when there is no IPP", () => {
    const state = { ...makeState(false), ippId: null };
    const result = toGeoJSON(state, behavior);
    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry.type).toBe("Point");
  });

  it("omits the direction feature when ipp has no direction marker", () => {
    const result = toGeoJSON(makeState(false), behavior);
    const direction = result.features.filter(
      (f: any) =>
        f.properties && f.properties.name === "Direction of Travel Line",
    );
    expect(direction).toHaveLength(0);
  });

  it("adds suggested search assignments as named routes", () => {
    const route = {
      rank: 1,
      names: ["Mirror Lake Trail"],
      lengthKm: 3.2,
      hours: 2.4,
      start: "road" as const,
      endsAtRoad: false,
      coordinates: [[-122.42, 37.77], [-122.41, 37.78]] as [number, number][],
    };
    const result = toGeoJSON(makeState(false), behavior, [route]);
    const last = result.features[result.features.length - 1];
    expect(last.geometry).toEqual({ type: "LineString", coordinates: route.coordinates });
    expect(last.properties.name).toBe("A1 Mirror Lake Trail");
    expect(last.properties.desc).toContain("3.2 km from a road");
  });
});

function setStore(includeDirection: boolean) {
  useAppStore.setState({ ...makeState(includeDirection), behavior });
}

function lastDownload() {
  const mock = vi.mocked(fileDownload);
  expect(mock).toHaveBeenCalledTimes(1);
  const [data, filename] = mock.mock.calls[0];
  return { data: data as string, filename: filename as string };
}

describe("downloadGPX", () => {
  beforeEach(() => {
    vi.mocked(fileDownload).mockClear();
  });

  it("produces a valid GPX 1.1 document with track segments for each ring", () => {
    setStore(false);
    downloadGPX();
    const { data, filename } = lastDownload();

    expect(filename).toMatch(/^\d+\.gpx$/);

    // Parse with the DOMParser available in jsdom
    const parsed = new DOMParser().parseFromString(data, "application/xml");
    expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);

    const gpx = parsed.documentElement;
    expect(gpx.tagName).toBe("gpx");
    expect(gpx.getAttribute("version")).toBe("1.1");
    expect(gpx.namespaceURI).toBe("http://www.topografix.com/GPX/1/1");

    const trks = parsed.getElementsByTagName("trk");
    // 4 ring LineStrings -> 4 tracks
    expect(trks).toHaveLength(4);
    // The IPP marker -> a waypoint
    const wpts = parsed.getElementsByTagName("wpt");
    expect(wpts).toHaveLength(1);
    expect(Number(wpts[0].getAttribute("lat"))).toBeCloseTo(ippLngLat.lat);

    // Each track should have a trkseg with 37 trkpt elements
    Array.from(trks).forEach((trk) => {
      const segs = trk.getElementsByTagName("trkseg");
      expect(segs).toHaveLength(1);
      const pts = segs[0].getElementsByTagName("trkpt");
      expect(pts).toHaveLength(37);
      Array.from(pts).forEach((pt) => {
        expect(pt.getAttribute("lat")).not.toBeNull();
        expect(pt.getAttribute("lon")).not.toBeNull();
        expect(Number.isFinite(Number(pt.getAttribute("lat")))).toBe(true);
        expect(Number.isFinite(Number(pt.getAttribute("lon")))).toBe(true);
      });
    });
  });

  it("includes a direction track when a direction marker is set", () => {
    setStore(true);
    downloadGPX();
    const { data } = lastDownload();

    const parsed = new DOMParser().parseFromString(data, "application/xml");
    const trks = parsed.getElementsByTagName("trk");
    // 4 rings + 1 direction line = 5 tracks
    expect(trks).toHaveLength(5);

    const names = Array.from(trks).map(
      (trk) => trk.getElementsByTagName("name")[0]?.textContent,
    );
    expect(names.filter((n) => n === "Direction of Travel Line")).toHaveLength(
      1,
    );
  });
});

describe("downloadKML", () => {
  beforeEach(() => {
    vi.mocked(fileDownload).mockClear();
  });

  it("produces a valid KML document with placemarks for each ring", () => {
    setStore(false);
    downloadKML();
    const { data, filename } = lastDownload();

    expect(filename).toMatch(/^\d+\.kml$/);
    expect(data).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(data).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
    expect(data).toContain("</kml>");

    const parsed = new DOMParser().parseFromString(data, "application/xml");
    expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);

    const placemarks = Array.from(parsed.getElementsByTagName("Placemark"));
    // The IPP marker + 4 rings -> 5 placemarks
    expect(placemarks).toHaveLength(5);
    expect(placemarks[0].getElementsByTagName("Point")).toHaveLength(1);

    placemarks.slice(1).forEach((pm) => {
      const lineStrings = pm.getElementsByTagName("LineString");
      expect(lineStrings).toHaveLength(1);
      const coords = lineStrings[0].getElementsByTagName("coordinates")[0];
      expect(coords).toBeDefined();
      const text = (coords.textContent || "").trim();
      expect(text.length).toBeGreaterThan(0);
      // Each coordinate triple is "lng,lat" (or "lng,lat,alt") joined by spaces
      const tuples = text.split(/\s+/);
      expect(tuples).toHaveLength(37);
      tuples.forEach((tuple) => {
        const parts = tuple.split(",");
        expect(parts.length).toBeGreaterThanOrEqual(2);
        expect(Number.isFinite(Number(parts[0]))).toBe(true);
        expect(Number.isFinite(Number(parts[1]))).toBe(true);
      });
    });
  });

  it("includes a direction placemark when a direction marker is set", () => {
    setStore(true);
    downloadKML();
    const { data } = lastDownload();

    const parsed = new DOMParser().parseFromString(data, "application/xml");
    const placemarks = parsed.getElementsByTagName("Placemark");
    // The IPP + 4 rings + 1 direction = 6 placemarks
    expect(placemarks).toHaveLength(6);

    const names = Array.from(placemarks).map(
      (pm) => pm.getElementsByTagName("name")[0]?.textContent,
    );
    expect(
      names.filter((n) => n === "Direction of Travel Line"),
    ).toHaveLength(1);
  });
});
