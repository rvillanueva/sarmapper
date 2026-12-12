import { create } from "zustand";

/** The open search's title, shown in the navbar and browser tab. */
interface ProjectState {
  title: string;
  /** Whether the planner named the search themselves: then it isn't named for them. */
  titleEdited: boolean;
  setTitle: (title: string) => void;
  /** A title the planner typed. */
  renameTitle: (title: string) => void;
  hydrateTitle: (title: string, edited: boolean) => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  title: "",
  titleEdited: false,
  setTitle: (title) => set((s) => (s.titleEdited ? s : { title })),
  renameTitle: (title) => set({ title, titleEdited: true }),
  hydrateTitle: (title, edited) => set({ title, titleEdited: edited }),
}));
