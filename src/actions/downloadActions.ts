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

/**
 * The map as GeoJSON for export: markers as points (GPX waypoints, KML
 * placemarks), then the distance rings around the IPP and the direction of
 * travel line.
 */
export function toGeoJSON(state: MapObjectsState, behavior: any) {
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
  return {
    type: "FeatureCollection" as const,
    features: features,
  };
}

export function downloadGPX() {
  const state = useAppStore.getState();
  const geoJSON = toGeoJSON(state, state.behavior);
  const gpxDoc = GeoJsonToGpx(geoJSON);
  const gpx = new XMLSerializer().serializeToString(gpxDoc);
  fileDownload(gpx, `${new Date().valueOf()}.gpx`);
}

export function downloadKML() {
  const state = useAppStore.getState();
  const geoJSON = toGeoJSON(state, state.behavior);
  const kml = toKML(geoJSON);
  fileDownload(kml, `${new Date().valueOf()}.kml`);
}
