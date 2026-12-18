import fileDownload from "js-file-download";
import GeoJsonToGpx from "@dwayneparton/geojson-to-gpx";
import toKML from "@maphubs/tokml";
import {
  createRingsLayer,
  createDirectionLineLayer,
} from "../services/statistics/geometry";
import { useAppStore } from "../store/appStore";
import {
  designationsOf,
  getIppPoint,
  getTravelPoint,
  type MapObjectsState,
} from "../services/mapObjects";

/** Marker names in exports say which marker is the IPP, unless the name already does. */
function exportName(name: string, isIpp: boolean) {
  return isIpp && !/\b(IPP|LKP|PLS)\b/i.test(name) ? `${name} (IPP)` : name;
}

/** A suggested search assignment's route, as exported. */
export interface ExportAssignment {
  rank: number;
  kind?: "flood" | "hotspot";
  names: string[];
  lengthKm: number;
  hours: number;
  start: "ipp" | "road";
  endsAtRoad: boolean;
  coordinates: [number, number][];
}

/** Route lines named A1, A2, ... so teams can load their assignment on a GPS. */
function assignmentFeatures(assignments: ExportAssignment[]) {
  return assignments.map((a) => {
    const route = a.names.length ? a.names.join(" → ") : "Unnamed trail";
    const desc =
      `Suggested hasty-search route (experimental simulation${
        a.kind === "flood" ? ", covering trail close to the LKP" : a.kind === "hotspot" ? ", to a simulated hotspot" : ""
      }): ${route}. ` +
      `${a.lengthKm.toFixed(1)} km from ${a.start === "road" ? "a road" : "the LKP"}, ` +
      `about ${a.hours.toFixed(1)} h ${a.endsAtRoad ? "one way, ending on a road" : "out and back"}.`;
    return {
      type: "Feature",
      properties: { name: `A${a.rank} ${route}`, desc, description: desc },
      geometry: { type: "LineString", coordinates: a.coordinates },
    };
  });
}

/**
 * The map as GeoJSON for export: markers as points (GPX waypoints, KML
 * placemarks), then the distance rings around the IPP, the direction of
 * travel line, and any suggested search assignments as routes.
 */
export function toGeoJSON(state: MapObjectsState, behavior: any, assignments: ExportAssignment[] = []) {
  let features: any[] = state.objects.map((o) => ({
    type: "Feature",
    properties: {
      name: exportName(o.name, designationsOf(state, o.id).includes("ipp")),
      ...(o.notes ? { desc: o.notes, description: o.notes } : {}),
    },
    geometry: { type: "Point", coordinates: [o.lngLat.lng, o.lngLat.lat] },
  }));
  const ipp = getIppPoint(state);
  if (ipp && behavior) {
    const ringsSource = createRingsLayer(ipp, behavior).toJSON().source as {
      data: { features: any[] };
    };
    features = features.concat(ringsSource.data.features);
    const travelPoint = getTravelPoint(state, behavior.distances);
    if (travelPoint) {
      const directionSource = createDirectionLineLayer(ipp, travelPoint).toJSON().source as { data: any };
      features = features.concat(directionSource.data);
    }
  }
  features = features.concat(assignmentFeatures(assignments));
  return {
    type: "FeatureCollection" as const,
    features: features,
  };
}

export function downloadGPX(assignments: ExportAssignment[] = []) {
  const state = useAppStore.getState();
  const geoJSON = toGeoJSON(state, state.behavior, assignments);
  const gpxDoc = GeoJsonToGpx(geoJSON);
  const gpx = new XMLSerializer().serializeToString(gpxDoc);
  fileDownload(gpx, `${new Date().valueOf()}.gpx`);
}

export function downloadKML(assignments: ExportAssignment[] = []) {
  const state = useAppStore.getState();
  const geoJSON = toGeoJSON(state, state.behavior, assignments);
  const kml = toKML(geoJSON);
  fileDownload(kml, `${new Date().valueOf()}.kml`);
}
