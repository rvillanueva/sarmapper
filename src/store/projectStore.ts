import { create } from "zustand";

/** The open search's title, shown in the navbar and browser tab. */
interface ProjectState {
  title: string;
  setTitle: (title: string) => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  title: "",
  setTitle: (title) => set({ title }),
}));
