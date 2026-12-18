import { create } from 'zustand';
import config from '../config/env';
import searchMap from './searchMap';
import { selectIpp, selectTravelPoint, useAppStore } from './appStore';
import SimulationClient from '../services/simulation/SimulationClient';
import { getDispersionAngles } from '../services/simulation/dispersion';
import type { SimulationOutput, SimulationRequest } from '../services/simulation/simulate';
import type { SimulationDisplayMode } from '../services/simulation/SimulationLayer';

export type SimulationStatus = 'idle' | 'running' | 'done' | 'error';

/** A ranked trail segment without its geometry (that stays in the map layer). */
export type TrailSegmentSummary = Omit<SimulationOutput['trailSegments'][number], 'coordinates'>;

/** A suggested search assignment, with its route (kept for export). */
export type SearchAssignment = SimulationOutput['assignments'][number];

type SimulationSummary = Pick<SimulationOutput, 'contours' | 'stats' | 'warnings' | 'terrain' | 'assignments' | 'flood'> & {
  trailSegments: TrailSegmentSummary[];
  /** Inputs the result was computed for, used to flag stale results. */
  inputKey: string;
  lpbDistancesKm: number[];
};

interface SimulationState {
  status: SimulationStatus;
  progress: number;
  message: string;
  error: string | null;
  result: SimulationSummary | null;
  stale: boolean;

  agents: number;
  hoursElapsed: number | null;
  /** Start subjects on the trail network and walk it (experimental). */
  walkTrails: boolean;
  /**
   * Distance ring (index into the LPB distances: 0 = 25%, 1 = 50%, 2 = 75%)
   * whose trail is all assigned before hotspots beyond it; null for none.
   */
  floodRing: number | null;
  mode: SimulationDisplayMode;
  showTracks: boolean;
  /** Outline the core and extent over the found-location shading. */
  showContours: boolean;
  /** Trail segment highlighted on the map and in the list. */
  selectedSegment: number | null;
  /** Search assignment highlighted on the map and in the list. */
  selectedAssignment: number | null;

  setAgents: (agents: number) => void;
  setHoursElapsed: (hours: number | null) => void;
  setWalkTrails: (walk: boolean) => void;
  setFloodRing: (ring: number | null) => void;
  setMode: (mode: SimulationDisplayMode) => void;
  setShowTracks: (show: boolean) => void;
  setShowContours: (show: boolean) => void;
  selectSegment: (rank: number | null, fly?: boolean) => void;
  /** Highlight a search assignment (toggles); `fit` frames its route. */
  selectAssignment: (rank: number | null, fit?: boolean) => void;
  /** Frame one of the drawn contours (0 = core, 1 = extent) on the map. */
  fitContour: (index: number) => void;
  run: () => Promise<void>;
  cancel: () => void;
  clear: () => void;
}

let client: SimulationClient | null = null;
const getClient = () => (client ??= new SimulationClient(config.mapboxPublicKey));

/** Snapshot of the app inputs a simulation depends on. */
function currentInputs() {
  const app = useAppStore.getState();
  const ipp = selectIpp(app);
  // The heading the simulation uses is the bearing from the IPP to this point.
  const direction = selectTravelPoint(app);
  const behavior = app.behavior;
  return { ipp, direction, behavior };
}

function inputKey(hoursElapsed: number | null, agents: number, walkTrails: boolean, floodRing: number | null) {
  const { ipp, direction, behavior } = currentInputs();
  const ll = (p?: { lng: number; lat: number } | null) => (p ? `${p.lng.toFixed(5)},${p.lat.toFixed(5)}` : '-');
  return [ll(ipp), ll(direction), behavior?._id ?? '-', hoursElapsed ?? '-', agents, walkTrails, floodRing ?? '-'].join('|');
}

/** Flag the result as stale when an input it was computed for has changed. */
function updateStale() {
  const { result, stale, hoursElapsed, agents, walkTrails, floodRing } = useSimulationStore.getState();
  if (!result) return;
  const nowStale = inputKey(hoursElapsed, agents, walkTrails, floodRing) !== result.inputKey;
  if (nowStale !== stale) useSimulationStore.setState({ stale: nowStale });
}

export const useSimulationStore = create<SimulationState>((set, get) => ({
  status: 'idle',
  progress: 0,
  message: '',
  error: null,
  result: null,
  stale: false,

  agents: 5000,
  hoursElapsed: null,
  walkTrails: false,
  floodRing: 1,
  mode: 'final',
  showTracks: false,
  showContours: false,
  selectedSegment: null,
  selectedAssignment: null,

  setAgents: agents => set({ agents }),
  setHoursElapsed: hoursElapsed => set({ hoursElapsed }),
  setWalkTrails: walkTrails => set({ walkTrails }),
  setFloodRing: floodRing => {
    set({ floodRing });
    updateStale();
  },
  setMode: mode => {
    set({ mode });
    searchMap.simulationLayer.setOptions({ mode });
  },
  setShowTracks: showTracks => {
    set({ showTracks });
    searchMap.simulationLayer.setOptions({ showTracks });
  },
  setShowContours: showContours => {
    set({ showContours });
    searchMap.simulationLayer.setOptions({ showContours });
  },

  selectSegment: (rank, fly = false) => {
    const next = get().selectedSegment === rank ? null : rank;
    set({ selectedSegment: next });
    searchMap.simulationLayer.setOptions({ selectedSegment: next });
    const sg = next != null ? get().result?.trailSegments.find(x => x.rank === next) : null;
    if (sg && fly) searchMap.flyTo({ lng: sg.lng, lat: sg.lat });
  },

  selectAssignment: (rank, fit = false) => {
    const next = get().selectedAssignment === rank ? null : rank;
    set({ selectedAssignment: next });
    searchMap.simulationLayer.setOptions({ selectedAssignment: next });
    const a = next != null ? get().result?.assignments.find(x => x.rank === next) : null;
    if (!a || !fit || !searchMap.map) return;
    let [west, south, east, north] = [180, 90, -180, -90];
    for (const [lng, lat] of a.coordinates) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    searchMap.map.fitBounds([[west, south], [east, north]], { padding: 80, maxZoom: 15, duration: 800 });
  },

  fitContour: index => {
    const b = get().result?.contours[index]?.bounds;
    if (!b || !searchMap.map) return;
    searchMap.map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: 60, maxZoom: 15, duration: 800 });
  },

  run: async () => {
    const { ipp, direction, behavior } = currentInputs();
    if (!ipp || !behavior) {
      set({ status: 'error', error: 'Place an initial planning point first.' });
      return;
    }
    const { agents, hoursElapsed, walkTrails, floodRing } = get();
    const request: SimulationRequest = {
      ipp: { lng: ipp.lng, lat: ipp.lat },
      direction: direction ? { lng: direction.lng, lat: direction.lat } : null,
      behavior: {
        hierarchy: behavior.hierarchy,
        distances: behavior.distances,
        // Only used to spread intended headings when a direction is set.
        dispersionAngles: getDispersionAngles(behavior.hierarchy),
      },
      agents,
      hoursElapsed,
      walkTrails,
      floodRing,
      seed: Math.floor(Math.random() * 2 ** 31),
      trackCount: 80,
    };
    const key = inputKey(hoursElapsed, agents, walkTrails, floodRing);
    set({ status: 'running', progress: 0, message: 'Starting', error: null });
    try {
      const output = await getClient().run(request, (progress, message) => set({ progress, message }));
      searchMap.simulationLayer.setOutput(output);
      set({
        status: 'done',
        progress: 1,
        selectedSegment: null,
        selectedAssignment: null,
        message: '',
        stale: false,
        result: {
          contours: output.contours,
          trailSegments: output.trailSegments.map(({ coordinates: _coordinates, ...rest }) => rest),
          assignments: output.assignments,
          flood: output.flood,
          stats: output.stats,
          warnings: output.warnings,
          terrain: output.terrain,
          inputKey: key,
          lpbDistancesKm: behavior.distances,
        },
      });
    } catch (err) {
      if ((err as Error).message === 'cancelled') return;
      set({ status: 'error', error: (err as Error).message });
    }
  },

  cancel: () => {
    client?.cancel();
    set(state => ({ status: state.result ? 'done' : 'idle', progress: 0, message: '' }));
  },

  clear: () => {
    client?.cancel();
    searchMap.simulationLayer.clear();
    set({ status: 'idle', result: null, stale: false, progress: 0, message: '', error: null, selectedSegment: null, selectedAssignment: null });
  },
}));

// Clicking a trail segment on the map selects it in the panel too.
searchMap.simulationLayer.setOnSelectSegment(rank => useSimulationStore.getState().selectSegment(rank));
searchMap.simulationLayer.setOnSelectAssignment(rank => useSimulationStore.getState().selectAssignment(rank));

// Flag the result as stale when the IPP, direction or behavior changes.
useAppStore.subscribe(updateStale);
