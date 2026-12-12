import { getDistance } from "geolib";
import { names } from "../data/behaviors";
import { selectIpp, useAppStore } from "../store/appStore";
import { designationsOf, getIppMarker, getTravelBearing, getTravelPoint, getTravelTarget } from "../services/mapObjects";
import searchMap from "../store/searchMap";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { bearingBetween, type LatLng } from "../utils/initialSetup";

const round = (n: number, digits: number) => {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
};

const point = (p: LatLng) => ({ lat: round(p.lat, 6), lng: round(p.lng, 6) });

const LEVEL_NAMES = [names.profiles, names.environments, names.terrain] as Record<string, string>[];

/** Distance (km) and bearing (degrees) from one point to another. */
export function relativeTo(from: LatLng, to: LatLng) {
  return {
    distance_km: round(getDistance(from, to) / 1000, 2),
    bearing_degrees: Math.round(bearingBetween(from, to)),
  };
}

export function describeBehavior() {
  const behavior = useAppStore.getState().behavior;
  if (!behavior) return null;
  const hierarchy: string[] = behavior.hierarchy ?? [];
  const d: number[] = behavior.distances ?? [];
  return {
    hierarchy,
    labels: hierarchy.map((key, i) => LEVEL_NAMES[i]?.[key] ?? key),
    cases_in_dataset: behavior.n,
    distance_rings_km: { "25%": d[0], "50%": d[1], "75%": d[2], "95%": d[3] },
  };
}

export function describeSimulation() {
  const sim = useSimulationStore.getState();
  const ipp = selectIpp(useAppStore.getState());
  const r = sim.result;
  return {
    status: sim.status,
    error: sim.status === "error" ? sim.error : undefined,
    settings: {
      subjects: sim.agents,
      hours_missing: sim.hoursElapsed,
      walk_trails: sim.walkTrails,
      display_mode: sim.mode,
      show_tracks: sim.showTracks,
      show_outlines: sim.showContours,
    },
    result: r
      ? {
          stale: sim.stale,
          // Named without percentages on purpose: the model is unvalidated.
          ...Object.fromEntries(
            r.contours.map((c, i) => [
              i === 0 ? "core" : "extent",
              {
                area_km2: round(c.areaKm2, 1),
                pieces: c.pieces,
                center: point(c),
                ...(ipp ? { center_from_lkp: relativeTo(ipp, c) } : {}),
              },
            ]),
          ),
          trail_segments: r.trailSegments.slice(0, 8).map((sg) => ({
            share_of_subjects: round(sg.probability, 3),
            rank: sg.rank,
            name: sg.name,
            kind: sg.kind,
            length_km: round(sg.lengthKm, 2),
            midpoint: point(sg),
            ...(ipp ? { from_lkp: relativeTo(ipp, sg) } : {}),
          })),
          selected_trail_segment: sim.selectedSegment,
          trail_network: {
            near_lkp: r.stats.trail.networkNearIpp,
            started_on_route: r.stats.trail.startedOnRoute,
            left_route: r.stats.trail.departures,
            ended_on_or_beside_route: r.stats.trail.endedOnRoute,
            falls: r.stats.stopReasons.fall,
          },
          simulated_distance_quantiles_km: r.stats.distanceQuantilesKm.map((x) => round(x, 2)),
          lpb_distance_quantiles_km: r.lpbDistancesKm,
          share_ending_near_trail_or_road: round(r.stats.endedNearRouteFraction, 2),
          mean_path_km: round(r.stats.meanPathKm, 2),
          strategies: r.stats.strategies,
          terrain: {
            has_elevation: r.terrain.hasElevation,
            trail_cells: r.terrain.trailCells,
            road_cells: r.terrain.roadCells,
          },
          warnings: r.warnings,
        }
      : null,
  };
}

const MAX_LISTED_OBJECTS = 60;

/** The map objects, with their designations and where they lie from the IPP. */
export function describeMapObjects() {
  const app = useAppStore.getState();
  const ipp = selectIpp(app);
  const list = app.objects.slice(0, MAX_LISTED_OBJECTS).map((o) => {
    const designations = designationsOf(app, o.id).map((d) =>
      d === "ipp" ? "last_known_point" : "direction_of_travel_target",
    );
    return {
      id: o.id,
      type: o.type,
      name: o.name,
      ...point(o.lngLat),
      ...(o.notes ? { notes: o.notes } : {}),
      ...(designations.length ? { designations } : {}),
      ...(ipp && app.ippId !== o.id ? { from_lkp: relativeTo(ipp, o.lngLat) } : {}),
    };
  });
  return app.objects.length > MAX_LISTED_OBJECTS
    ? { objects: list, not_listed: app.objects.length - MAX_LISTED_OBJECTS }
    : { objects: list };
}

export function describeSetup() {
  const app = useAppStore.getState();
  const ipp = getIppMarker(app);
  const bearing = getTravelBearing(app);
  const arrow = getTravelPoint(app, app.behavior?.distances);
  const target = getTravelTarget(app);
  return {
    last_known_point: ipp ? { marker_id: ipp.id, name: ipp.name, ...point(ipp.lngLat) } : null,
    direction_of_travel:
      bearing !== null
        ? {
            bearing_degrees: Math.round(bearing),
            ...(target ? { toward_marker: { id: target.id, name: target.name } } : {}),
            ...(arrow ? { arrow: point(arrow) } : {}),
          }
        : null,
  };
}

/** JSON snapshot of everything the assistant can see and change. */
export function getAppSnapshot() {
  const map = searchMap.map;
  const bounds = map?.getBounds();
  const center = map?.getCenter();
  return {
    ...describeSetup(),
    map_objects: describeMapObjects(),
    subject_profile: describeBehavior(),
    map: {
      center: center ? point(center) : null,
      zoom: map ? round(map.getZoom(), 1) : null,
      bounds: bounds
        ? {
            south: round(bounds.getSouth(), 4),
            west: round(bounds.getWest(), 4),
            north: round(bounds.getNorth(), 4),
            east: round(bounds.getEast(), 4),
          }
        : null,
      style: useUiStore.getState().mapStyleId,
    },
    simulation: describeSimulation(),
  };
}
