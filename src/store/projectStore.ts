import { create } from "zustand";
import type { UrlLngLat } from "../utils/urlState";

/** The open search's title, which follows its last known point. */
interface ProjectState {
  title: string;
  /** Where the title was named after; unset while it comes from the prompt. */
  titlePoint?: UrlLngLat;
  setTitle: (title: string, titlePoint?: UrlLngLat) => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  title: "",
  titlePoint: undefined,
  setTitle: (title, titlePoint) => set({ title, titlePoint }),
}));
