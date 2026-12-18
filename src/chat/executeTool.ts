import { names } from "../data/behaviors";
import { lookupPlaces } from "../server/lookupPlaces";
import LngLat from "../services/LngLat";
import BehaviorProfiles from "../services/statistics/StatisticalBehaviorProfiles";
import { selectIpp, useAppStore } from "../store/appStore";
import { getMarker, getTravelPoint } from "../services/mapObjects";
import searchMap from "../store/searchMap";
import { useSimulationStore } from "../store/simulationStore";
import { useUiStore } from "../store/uiStore";
import { hoursMissing, useSearchStatsStore } from "../store/searchStatsStore";
import { formatDuration, isLocalTime } from "../services/weather/summary";
import { bearingBetween, mergeBehaviorKeys, normalizeBearing, type LatLng } from "../utils/initialSetup";
import {
  describeBehavior,
  describeSearchStats,
  describeSetup,
  describeSimulation,
  getAppSnapshot,
  relativeTo,
} from "./appState";
import { isToolName, toolInputSchemas, type ToolName } from "./tools";

export interface ToolOutcome {
  /** Sent back to Claude as the tool result. */
  content: string;
  isError: boolean;
  /** One line for the chat's tool chip. */
  summary: string;
}

const profiles = new BehaviorProfiles();
const DEFAULT_HIERARCHY = ["hiker", "temperate", "mtn"];
const LEVEL_NAMES = [names.profiles, names.environments, names.terrain] as Record<string, string>[];

class ToolError extends Error {}

const ok = (summary: string, data: unknown): ToolOutcome => ({
  content: JSON.stringify(data),
  isError: false,
  summary,
});

const fmt = (p: LatLng) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
const cardinal = (deg: number) =>
  ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(normalizeBearing(deg) / 45) % 8];

const currentIpp = (): LatLng | null => selectIpp(useAppStore.getState());

function requireMarker(id: string) {
  const marker = getMarker(useAppStore.getState(), id);
  if (!marker) throw new ToolError(`There is no marker with id ${id}. Read map_objects in the app state for ids.`);
  return marker;
}

function requireIpp(): LatLng {
  const ipp = currentIpp();
  if (!ipp) throw new ToolError("No last known point is set. Set one with set_last_known_point first.");
  return ipp;
}

/** The outermost nonzero ring distance in km. */
function outerRingKm(): number {
  const d: number[] = useAppStore.getState().behavior?.distances ?? [];
  return Math.max(0.5, ...d.filter((x) => x > 0));
}

function fitTo(points: LatLng[], marginKm: number) {
  const map = searchMap.map;
  if (!map || points.length === 0) return;
  let [s, w, n, e] = [90, 180, -90, -180];
  for (const p of points) {
    const around = [0, 90, 180, 270].map((b) => new LngLat(p).moveTo(b, marginKm * 1000));
    for (const q of [p, ...around]) {
      s = Math.min(s, q.lat);
      n = Math.max(n, q.lat);
      w = Math.min(w, q.lng);
      e = Math.max(e, q.lng);
    }
  }
  map.fitBounds(
    [
      [w, s],
      [e, n],
    ],
    { padding: 48, maxZoom: 15, duration: 1200 },
  );
}

type Handlers = {
  [K in ToolName]: (input: ReturnType<(typeof toolInputSchemas)[K]["parse"]>) => Promise<ToolOutcome>;
};

const handlers: Handlers = {
  async get_app_state() {
    return ok("Read the map state", getAppSnapshot());
  },

  async search_places({ query }) {
    const result = await lookupPlaces(query);
    if (!result.ok) throw new ToolError(result.error);
    const n = result.candidates.length;
    return {
      content: n ? JSON.stringify(result.candidates) : "No results.",
      isError: false,
      summary: `“${query}”: ${n} result${n === 1 ? "" : "s"}`,
    };
  },

  async set_last_known_point({ lat, lng, marker_id, name, fly_to }) {
    const store = useAppStore.getState();
    let point: LatLng;
    if (marker_id !== undefined) {
      const marker = requireMarker(marker_id);
      store.designateIpp(marker.id);
      point = marker.lngLat;
      if (lat !== undefined && lng !== undefined) {
        point = { lat, lng };
        store.updateObject(marker.id, { lngLat: point });
      }
    } else {
      point = { lat: lat!, lng: lng! };
      store.placeIpp(point);
    }
    const ippId = useAppStore.getState().ippId!;
    if (name !== undefined) useAppStore.getState().updateObject(ippId, { name });
    if (fly_to !== false) searchMap.flyTo(point);
    const setup = describeSetup();
    const marker = getMarker(useAppStore.getState(), ippId)!;
    return ok(`${marker.name}: ${fmt(point)}`, setup);
  },

  async set_direction_of_travel({ bearing_degrees, toward_lat, toward_lng, toward_marker_id }) {
    const ipp = requireIpp();
    const store = useAppStore.getState();
    let target: LatLng | null = null;
    if (toward_marker_id !== undefined) {
      const marker = requireMarker(toward_marker_id);
      if (marker.id === store.ippId) throw new ToolError("That marker is the IPP; the subject can't head toward it.");
      store.setTravel({ kind: "toward", markerId: marker.id });
      target = marker.lngLat;
    } else if (bearing_degrees !== undefined) {
      store.setTravel({ kind: "bearing", bearing: bearing_degrees });
    } else {
      target = { lat: toward_lat!, lng: toward_lng! };
      store.setTravel({ kind: "bearing", bearing: bearingBetween(ipp, target) });
    }
    const state = useAppStore.getState();
    const bearing = Math.round(bearingBetween(ipp, getTravelPoint(state, state.behavior?.distances)!));
    return ok(`${bearing}° ${cardinal(bearing)}`, {
      ...describeSetup().direction_of_travel,
      ...(target ? { target: relativeTo(ipp, target) } : {}),
    });
  },

  async clear_search_setup({ which }) {
    if (which === "direction_of_travel") searchMap.clearTravel();
    // The direction is relative to the IPP, so removing the IPP clears it too.
    else searchMap.clearIPPMarker();
    const label = which === "both" ? "IPP and direction" : which.replace(/_/g, " ");
    return ok(`${label[0].toUpperCase()}${label.slice(1)} cleared`, { cleared: which });
  },

  async add_marker({ lat, lng, name, notes }) {
    const id = useAppStore.getState().addMarker({ lngLat: { lat, lng }, name, notes });
    const ipp = currentIpp();
    return ok(name, {
      id,
      name,
      lat,
      lng,
      ...(ipp ? { from_lkp: relativeTo(ipp, { lat, lng }) } : {}),
    });
  },

  async update_marker({ marker_id, name, notes, lat, lng }) {
    const marker = requireMarker(marker_id);
    if ((lat === undefined) !== (lng === undefined)) throw new ToolError("Give both lat and lng to move a marker.");
    useAppStore.getState().updateObject(marker.id, {
      ...(name !== undefined ? { name } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(lat !== undefined && lng !== undefined ? { lngLat: { lat, lng } } : {}),
    });
    const updated = requireMarker(marker.id);
    return ok(updated.name, { id: updated.id, name: updated.name, ...updated.lngLat, notes: updated.notes ?? null });
  },

  async remove_map_object({ id }) {
    const object = requireMarker(id);
    useAppStore.getState().removeObject(id);
    if (useUiStore.getState().selectedObjectId === id) useUiStore.getState().selectObject(null);
    return ok(`${object.name} removed`, { removed: id, ...describeSetup() });
  },

  async set_subject_profile({ profile, environment, terrain }) {
    const current: string[] = useAppStore.getState().behavior?.hierarchy ?? [];
    const base = DEFAULT_HIERARCHY.map((d, i) => current[i] ?? d);
    // Levels the assistant leaves out keep their current value.
    const requested = mergeBehaviorKeys(base, [profile, environment, terrain]);
    const behavior = profiles.getClosestBehaviorByHierarchy(requested);
    // The direction arrow moves to the new 50% ring by itself.
    searchMap.setBehavior(behavior);
    const applied = describeBehavior();
    const labels = behavior.hierarchy.map((k, i) => LEVEL_NAMES[i]?.[k] ?? k);
    const requestedLevels = [profile, environment, terrain];
    const substituted = requestedLevels.some(
      (k, i) => k !== undefined && behavior.hierarchy[i] !== k,
    );
    return ok(labels.join(" · "), {
      applied,
      ...(substituted
        ? { note: "The exact combination isn't in the dataset; the closest available profile was used." }
        : {}),
    });
  },

  async set_map_view({ lat, lng, zoom, fit }) {
    const map = searchMap.map;
    if (!map) throw new ToolError("The map hasn't loaded yet.");
    if (fit === "search_area") {
      const ipp = requireIpp();
      fitTo([ipp], outerRingKm());
      return ok("Fit to search area", { fit, outer_ring_km: outerRingKm() });
    }
    if (fit === "simulation_core" || fit === "simulation_extent") {
      const index = fit === "simulation_core" ? 0 : 1;
      const sim = useSimulationStore.getState();
      if (!sim.result?.contours[index]?.bounds) throw new ToolError("There is no simulation result to show.");
      sim.fitContour(index);
      return ok(index === 0 ? "Fit to simulated core" : "Fit to simulated extent", { fit });
    }
    if (lat === undefined || lng === undefined) {
      if (zoom === undefined) throw new ToolError("Give lat and lng, a zoom, or fit.");
      map.easeTo({ zoom });
      return ok(`Zoom ${zoom}`, { zoom });
    }
    map.flyTo({ center: { lat, lng }, ...(zoom !== undefined ? { zoom } : {}) });
    useAppStore.getState().setMapCenter({ lat, lng });
    return ok(fmt({ lat, lng }), { center: { lat, lng }, zoom: zoom ?? map.getZoom() });
  },

  async set_map_style({ style }) {
    useUiStore.getState().setMapStyle(style as never);
    return ok(style[0].toUpperCase() + style.slice(1), { style });
  },

  async configure_simulation({ subjects, hours_missing, display_mode, show_tracks, show_outlines, walk_trails, flood_ring }) {
    const sim = useSimulationStore.getState();
    if (
      sim.status === "running" &&
      (subjects !== undefined || hours_missing !== undefined || walk_trails !== undefined || flood_ring !== undefined)
    ) {
      throw new ToolError("A simulation is running; wait for it to finish before changing its inputs.");
    }
    const changes: string[] = [];
    if (subjects !== undefined) {
      sim.setAgents(subjects);
      changes.push(`${subjects.toLocaleString()} subjects`);
    }
    if (hours_missing !== undefined) {
      sim.setHoursElapsed(hours_missing);
      changes.push(hours_missing === null ? "no time limit" : `${hours_missing} h missing`);
    }
    if (display_mode !== undefined) {
      sim.setMode(display_mode);
      changes.push(display_mode === "final" ? "found locations" : "travel corridors");
    }
    if (walk_trails !== undefined) {
      sim.setWalkTrails(walk_trails);
      changes.push(walk_trails ? "walking the trail network" : "cross-country movement only");
    }
    if (flood_ring !== undefined) {
      sim.setFloodRing(flood_ring === "none" ? null : ["25", "50", "75"].indexOf(flood_ring));
      changes.push(flood_ring === "none" ? "hotspot routes only" : `assign all trail within the ${flood_ring}% ring`);
    }
    if (show_tracks !== undefined) {
      sim.setShowTracks(show_tracks);
      changes.push(show_tracks ? "tracks on" : "tracks off");
    }
    if (show_outlines !== undefined) {
      sim.setShowContours(show_outlines);
      changes.push(show_outlines ? "outlines on" : "outlines off");
    }
    useUiStore.getState().setSimulationPanelOpen(true);
    return ok(changes.join(", ") || "No changes", { settings: describeSimulation().settings });
  },

  async set_time_last_seen({ last_seen }) {
    const stats = useSearchStatsStore.getState();
    if (last_seen === null) {
      stats.setMissingSince(null);
      return ok("Cleared", { last_seen: null });
    }
    if (!isLocalTime(last_seen)) throw new ToolError(`${last_seen} is not a valid date and time.`);
    const previous = stats.missingSince;
    stats.setMissingSince(last_seen);
    await useSearchStatsStore.getState().refreshWeather();
    const hours = hoursMissing();
    if (hours !== null && hours < 0) {
      useSearchStatsStore.getState().setMissingSince(previous);
      throw new ToolError(
        `${last_seen} is in the future at the LKP (local time now: ${describeSearchStats().local_time_now}).`,
      );
    }
    useUiStore.getState().setStatsPanelOpen(true);
    const summary = useSearchStatsStore.getState().summary;
    const temps =
      summary && summary.minC !== null && summary.maxC !== null
        ? ` · ${Math.round(summary.minC)} to ${Math.round(summary.maxC)} °C`
        : "";
    return ok(`Missing ${formatDuration(hours ?? 0)}${temps}`, {
      ...describeSearchStats(),
      simulation_hours_missing: useSimulationStore.getState().hoursElapsed,
    });
  },

  async run_simulation() {
    requireIpp();
    const store = useSimulationStore;
    if (store.getState().status === "running") {
      throw new ToolError("A simulation is already running.");
    }
    useUiStore.getState().setSimulationPanelOpen(true);
    const before = store.getState().result;
    await store.getState().run();
    const after = store.getState();
    if (after.status === "error") throw new ToolError(after.error ?? "The simulation failed.");
    if (after.result === before) throw new ToolError("The simulation was cancelled.");
    const n = after.result?.trailSegments.length ?? 0;
    const a = after.result?.assignments.length ?? 0;
    const parts = [
      ...(n ? [`${n} trail segment${n === 1 ? "" : "s"} ranked`] : []),
      ...(a ? [`${a} assignment${a === 1 ? "" : "s"} suggested`] : []),
    ];
    return ok(parts.length ? parts.join(", ") : "Done", describeSimulation());
  },

  async clear_simulation() {
    useSimulationStore.getState().clear();
    return ok("Cleared", { cleared: true });
  },

  async select_trail_segment({ rank }) {
    const sim = useSimulationStore.getState();
    if (rank === null) {
      if (sim.selectedSegment !== null) sim.selectSegment(sim.selectedSegment);
      return ok("Selection cleared", { selected_trail_segment: null });
    }
    const sg = sim.result?.trailSegments.find((x) => x.rank === rank);
    if (!sg) throw new ToolError(`There is no trail segment ranked T${rank}.`);
    // selectSegment toggles, so only call it when the selection changes.
    if (sim.selectedSegment !== rank) sim.selectSegment(rank, true);
    else searchMap.flyTo({ lat: sg.lat, lng: sg.lng });
    useUiStore.getState().setSimulationPanelOpen(true);
    return ok(`Trail segment T${rank}`, { selected_trail_segment: rank });
  },

  async select_search_assignment({ rank }) {
    const sim = useSimulationStore.getState();
    if (rank === null) {
      if (sim.selectedAssignment !== null) sim.selectAssignment(sim.selectedAssignment);
      return ok("Selection cleared", { selected_search_assignment: null });
    }
    const a = sim.result?.assignments.find((x) => x.rank === rank);
    if (!a) throw new ToolError(`There is no search assignment A${rank}.`);
    if (sim.mode !== "final") sim.setMode("final");
    // selectAssignment toggles: select it if needed, then frame it.
    if (sim.selectedAssignment === rank) sim.selectAssignment(null);
    useSimulationStore.getState().selectAssignment(rank, true);
    useUiStore.getState().setSimulationPanelOpen(true);
    return ok(`Assignment A${rank}`, { selected_search_assignment: rank });
  },

  async show_panel({ panel }) {
    const ui = useUiStore.getState();
    if (panel === "simulation") ui.setSimulationPanelOpen(true);
    else if (panel === "map_objects") ui.setObjectsPanelOpen(true);
    else if (panel === "search_stats") ui.setStatsPanelOpen(true);
    else ui.setActiveModal(panel === "behavior_details" ? "behavior" : panel);
    return ok(panel.replace(/_/g, " "), { opened: panel });
  },
};

const MAP_INDEPENDENT_TOOLS = new Set<ToolName>(["get_app_state", "search_places", "show_panel"]);
const MAP_LOAD_TIMEOUT_MS = 20_000;

function mapLoaded(): Promise<void> {
  if (searchMap.isLoaded) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new ToolError("The map is still loading. Try again in a moment.")),
      MAP_LOAD_TIMEOUT_MS,
    );
    searchMap.whenLoaded(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Validates a tool call from Claude and runs it against the map. */
export async function executeTool(name: string, input: unknown): Promise<ToolOutcome> {
  if (!isToolName(name)) {
    return { content: `Unknown tool ${name}.`, isError: true, summary: "Unknown tool" };
  }
  const parsed = toolInputSchemas[name].safeParse(input ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join("; ");
    return { content: `Invalid input: ${message}`, isError: true, summary: "Invalid input" };
  }
  try {
    // Drawing markers and rings before the style loads throws, so wait for
    // the map first.
    if (!MAP_INDEPENDENT_TOOLS.has(name)) await mapLoaded();
    return await (handlers[name] as (i: unknown) => Promise<ToolOutcome>)(parsed.data);
  } catch (error) {
    const message =
      error instanceof ToolError ? error.message : `Failed: ${(error as Error).message ?? error}`;
    return { content: message, isError: true, summary: message };
  }
}
