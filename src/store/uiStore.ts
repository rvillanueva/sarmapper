import { create } from "zustand";
import { DEFAULT_MAP_STYLE, MAP_STYLES, type MapStyleId } from "../services/map/mapStyles";
import searchMap from "./searchMap";

export type ModalType = "markers" | "behavior" | "export" | "about" | null;

/** Interface state that both the UI and the chat assistant change. */
interface UiState {
  activeModal: ModalType;
  simulationPanelOpen: boolean;
  /** The side sheet with the simulation's settings and full results. */
  simulationDetailsOpen: boolean;
  statsPanelOpen: boolean;
  mapStyleId: MapStyleId;
  setActiveModal: (modal: ModalType) => void;
  setSimulationPanelOpen: (open: boolean) => void;
  setSimulationDetailsOpen: (open: boolean) => void;
  setStatsPanelOpen: (open: boolean) => void;
  setMapStyle: (id: MapStyleId) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeModal: null,
  simulationPanelOpen: false,
  simulationDetailsOpen: false,
  statsPanelOpen: false,
  mapStyleId: DEFAULT_MAP_STYLE.id,
  setActiveModal: (activeModal) => set({ activeModal }),
  setSimulationPanelOpen: (simulationPanelOpen) =>
    set(simulationPanelOpen ? { simulationPanelOpen } : { simulationPanelOpen, simulationDetailsOpen: false }),
  setSimulationDetailsOpen: (simulationDetailsOpen) =>
    set(simulationDetailsOpen ? { simulationDetailsOpen, simulationPanelOpen: true } : { simulationDetailsOpen }),
  setStatsPanelOpen: (statsPanelOpen) => set({ statsPanelOpen }),
  setMapStyle: (id) => {
    const style = MAP_STYLES.find((s) => s.id === id);
    if (!style) return;
    set({ mapStyleId: id });
    searchMap.simulationLayer.setOptions({ washBasemap: style.light });
    searchMap.setMapStyle(style.url);
  },
}));
