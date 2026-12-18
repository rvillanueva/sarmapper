import { getDistance } from "geolib";
import { names } from "../data/behaviors";
import { selectIpp, useAppStore } from "../store/appStore";
import { designationsOf, getIppMarker, getTravelBearing, getTravelPoint, getTravelTarget } from "../services/mapObjects";
import searchMap from "../store/searchMap";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { hoursMissing, localNow, useSearchStatsStore } from "../store/searchStatsStore";
import { describeWeatherCode } from "../services/weather/summary";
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
      flood_ring: sim.floodRing === null ? "none" : ["25", "50", "75"][sim.floodRing],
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
          search_assignments_flood_ring: r.flood
            ? {
                ring_percent: r.flood.ring,
                radius_km: round(r.flood.radiusKm, 1),
                trail_km_inside: round(r.flood.trailKm, 1),
                trail_km_assigned: round(r.flood.assignedKm, 1),
              }
            : null,
          search_assignments: r.assignments.map((a) => ({
            rank: a.rank,
            tier: a.kind === "flood" ? "inside_flood_ring" : "hotspot_beyond",
            share_of_subjects: round(a.probability, 3),
            trails: a.names,
            length_km: round(a.lengthKm, 1),
            climb_m: Math.round(a.climbM),
            hours: round(a.hours, 1),
            starts_from: a.start === "road" ? "road" : "lkp",
            start: point(a),
            ends_on_road: a.endsAtRoad,
            sweeps_trail_segments: a.segmentRanks,
          })),
          selected_search_assignment: sim.selectedAssignment,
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

/** Days of weather listed day by day in the snapshot; longer searches get the totals only. */
const MAX_WEATHER_DAYS = 10;

function describeWeather() {
  const stats = useSearchStatsStore.getState();
  const w = stats.summary;
  if (stats.weatherStatus !== "done" || !w) {
    return {
      status: stats.weatherStatus === "done" ? "no_data" : stats.weatherStatus,
      ...(stats.weatherError ? { error: stats.weatherError } : {}),
    };
  }
  const r1 = (n: number | null) => (n === null ? null : round(n, 1));
  return {
    status: "done",
    source: "Open-Meteo modelled hourly weather at the LKP",
    grid_elevation_m: stats.weather?.elevationM ?? null,
    period: { from: w.from, to: w.to, hours: w.hours, truncated: w.truncated },
    air_temp_c: { min: r1(w.minC), max: r1(w.maxC) },
    coldest_feels_like_c: r1(w.apparentMinC),
    precipitation_mm: w.precipitationMm,
    snowfall_cm: w.snowfallCm,
    wet_hours: w.wetHours,
    hours_at_or_below_freezing: w.freezingHours,
    dark_hours: w.darkHours,
    max_wind_kmh: r1(w.maxWindKmh),
    max_gust_kmh: r1(w.maxGustKmh),
    latest_hour: w.latest
      ? {
          time: w.latest.time,
          conditions: describeWeatherCode(w.latest.weatherCode),
          temp_c: r1(w.latest.temperatureC),
          feels_like_c: r1(w.latest.apparentC),
          wind_kmh: r1(w.latest.windKmh),
        }
      : null,
    ...(w.days.length <= MAX_WEATHER_DAYS
      ? {
          days: w.days.map((d) => ({
            date: d.date,
            conditions: describeWeatherCode(d.weatherCode),
            min_c: r1(d.minC),
            max_c: r1(d.maxC),
            precipitation_mm: d.precipitationMm,
            snowfall_cm: d.snowfallCm,
            max_gust_kmh: r1(d.maxGustKmh),
            sunrise: d.sunrise,
            sunset: d.sunset,
          })),
        }
      : {}),
  };
}

/** Time missing and weather since, in the LKP's local time. */
export function describeSearchStats() {
  const stats = useSearchStatsStore.getState();
  const hours = hoursMissing(stats);
  return {
    local_time_now: localNow(stats),
    time_zone:
      stats.timeZone ??
      `${Intl.DateTimeFormat().resolvedOptions().timeZone} (the planner's browser; the LKP's zone is known once weather loads)`,
    last_seen: stats.missingSince,
    hours_missing: hours === null ? null : round(hours, 1),
    weather_since_last_seen: stats.missingSince ? describeWeather() : null,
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
    search: describeSearchStats(),
    simulation: describeSimulation(),
  };
}
