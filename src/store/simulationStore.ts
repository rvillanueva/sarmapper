import { create } from 'zustand';
import config from '../config/env';
import searchMap from './searchMap';
import { useAppStore } from './appStore';
import SimulationClient from '../services/simulation/SimulationClient';
import { getDispersionAngles } from '../services/simulation/dispersion';
import type { SimulationOutput, SimulationRequest } from '../services/simulation/simulate';
import type { SimulationDisplayMode } from '../services/simulation/SimulationLayer';

export type SimulationStatus = 'idle' | 'running' | 'done' | 'error';

/** A ranked trail segment without its geometry (that stays in the map layer). */
export type TrailSegmentSummary = Omit<SimulationOutput['trailSegments'][number], 'coordinates'>;

type SimulationSummary = Pick<SimulationOutput, 'hotspots' | 'stats' | 'warnings' | 'terrain'> & {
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
  mode: SimulationDisplayMode;
  showTracks: boolean;
  /** Hotspot highlighted on the map and in the list. */
  selectedRank: number | null;
  /** Trail segment highlighted on the map and in the list. */
  selectedSegment: number | null;

  setAgents: (agents: number) => void;
  setHoursElapsed: (hours: number | null) => void;
  setWalkTrails: (walk: boolean) => void;
  setMode: (mode: SimulationDisplayMode) => void;
  setShowTracks: (show: boolean) => void;
  selectHotspot: (rank: number | null, fly?: boolean) => void;
  selectSegment: (rank: number | null, fly?: boolean) => void;
  run: () => Promise<void>;
  cancel: () => void;
  clear: () => void;
}

let client: SimulationClient | null = null;
const getClient = () => (client ??= new SimulationClient(config.mapboxPublicKey));

/** Snapshot of the app inputs a simulation depends on. */
function currentInputs() {
  const app = useAppStore.getState();
  const ipp = app.markers.byId.ipp?.lngLat;
  const direction = app.markers.byId.direction?.lngLat;
  const behavior = app.behavior;
  return { ipp, direction, behavior };
}

function inputKey(hoursElapsed: number | null, agents: number, walkTrails: boolean) {
  const { ipp, direction, behavior } = currentInputs();
  const ll = (p?: { lng: number; lat: number }) => (p ? `${p.lng.toFixed(5)},${p.lat.toFixed(5)}` : '-');
  return [ll(ipp), ll(direction), behavior?._id ?? '-', hoursElapsed ?? '-', agents, walkTrails].join('|');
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
  mode: 'final',
  showTracks: false,
  selectedRank: null,
  selectedSegment: null,

  setAgents: agents => set({ agents }),
  setHoursElapsed: hoursElapsed => set({ hoursElapsed }),
  setWalkTrails: walkTrails => set({ walkTrails }),
  setMode: mode => {
    set({ mode });
    searchMap.simulationLayer.setOptions({ mode });
  },
  setShowTracks: showTracks => {
    set({ showTracks });
    searchMap.simulationLayer.setOptions({ showTracks });
  },

  selectHotspot: (rank, fly = false) => {
    const next = get().selectedRank === rank ? null : rank;
    set({ selectedRank: next });
    searchMap.simulationLayer.setOptions({ selectedRank: next });
    const h = next != null ? get().result?.hotspots.find(x => x.rank === next) : null;
    if (h && fly) searchMap.flyTo({ lng: h.lng, lat: h.lat });
  },

  selectSegment: (rank, fly = false) => {
    const next = get().selectedSegment === rank ? null : rank;
    set({ selectedSegment: next });
    searchMap.simulationLayer.setOptions({ selectedSegment: next });
    const sg = next != null ? get().result?.trailSegments.find(x => x.rank === next) : null;
    if (sg && fly) searchMap.flyTo({ lng: sg.lng, lat: sg.lat });
  },

  run: async () => {
    const { ipp, direction, behavior } = currentInputs();
    if (!ipp || !behavior) {
      set({ status: 'error', error: 'Place an initial planning point first.' });
      return;
    }
    const { agents, hoursElapsed, walkTrails } = get();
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
      seed: Math.floor(Math.random() * 2 ** 31),
      trackCount: 80,
    };
    const key = inputKey(hoursElapsed, agents, walkTrails);
    set({ status: 'running', progress: 0, message: 'Starting', error: null });
    try {
      const output = await getClient().run(request, (progress, message) => set({ progress, message }));
      searchMap.simulationLayer.setOutput(output);
      set({
        status: 'done',
        progress: 1,
        selectedRank: null,
        selectedSegment: null,
        message: '',
        stale: false,
        result: {
          hotspots: output.hotspots,
          trailSegments: output.trailSegments.map(({ coordinates: _coordinates, ...rest }) => rest),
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
    set({ status: 'idle', result: null, stale: false, progress: 0, message: '', error: null, selectedRank: null, selectedSegment: null });
  },
}));

// Clicking a hotspot badge on the map selects it in the panel too.
searchMap.simulationLayer.setOnSelect(rank => useSimulationStore.getState().selectHotspot(rank));
searchMap.simulationLayer.setOnSelectSegment(rank => useSimulationStore.getState().selectSegment(rank));

// Flag the result as stale when the IPP, direction or behavior changes.
useAppStore.subscribe(() => {
  const { result, stale, hoursElapsed, agents, walkTrails } = useSimulationStore.getState();
  if (!result) return;
  const nowStale = inputKey(hoursElapsed, agents, walkTrails) !== result.inputKey;
  if (nowStale !== stale) useSimulationStore.setState({ stale: nowStale });
});
