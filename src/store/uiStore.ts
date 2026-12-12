import { create } from "zustand";
import { DEFAULT_MAP_STYLE, MAP_STYLES, type MapStyleId } from "../services/map/mapStyles";
import searchMap from "./searchMap";

export type ModalType = "markers" | "behavior" | "export" | "about" | null;

/** Interface state that both the UI and the chat assistant change. */
interface UiState {
  activeModal: ModalType;
  simulationPanelOpen: boolean;
  statsPanelOpen: boolean;
  mapStyleId: MapStyleId;
  setActiveModal: (modal: ModalType) => void;
  setSimulationPanelOpen: (open: boolean) => void;
  setStatsPanelOpen: (open: boolean) => void;
  setMapStyle: (id: MapStyleId) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeModal: null,
  simulationPanelOpen: false,
  statsPanelOpen: false,
  mapStyleId: DEFAULT_MAP_STYLE.id,
  setActiveModal: (activeModal) => set({ activeModal }),
  setSimulationPanelOpen: (simulationPanelOpen) => set({ simulationPanelOpen }),
  setStatsPanelOpen: (statsPanelOpen) => set({ statsPanelOpen }),
  setMapStyle: (id) => {
    const style = MAP_STYLES.find((s) => s.id === id);
    if (!style) return;
    set({ mapStyleId: id });
    searchMap.setMapStyle(style.url);
  },
}));
