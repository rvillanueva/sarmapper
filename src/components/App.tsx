"use client";

import { useEffect, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import "./App.css";
import Navbar, { type MobileView } from "./Navbar";
import MapSwitcher from "./MapSwitcher";
import ExportMenu from "./ExportMenu";
import Legend from "./Legend";
import BehaviorBadge from "./BehaviorBadge";
import MapContextMenu from "./MapContextMenu";
import SimulationPanel from "./SimulationPanel";
import ObjectsPanel from "./ObjectsPanel";
import SearchStatsPanel from "./SearchStatsPanel";
import SimulationDetails from "./simulation/SimulationDetails";
import ChatPanel, { START_SUGGESTIONS } from "./ChatPanel";
import StartDialog from "./StartDialog";
import { MAX_CHAT_WIDTH, MIN_CHAT_WIDTH, useResizableWidth } from "./useResizableWidth";
import "mapbox-gl/dist/mapbox-gl.css";
import { useAppStore } from "../store/appStore";
import { getIppPoint, loadMapObjects, saveMapObjects } from "../services/mapObjects";
import { useUiStore } from "../store/uiStore";
import { useChatStore } from "../store/chatStore";
import { useSearchStatsStore } from "../store/searchStatsStore";
import searchMap from "../store/searchMap";
import BehaviorProfiles from "../services/statistics/StatisticalBehaviorProfiles";
import {
  getProject,
  hasContent,
  newProject,
  projectPath,
  saveProject,
  UNTITLED,
  titleFromPrompt,
  type Project,
} from "../store/projects";
import { readUrlState } from "../utils/urlState";
import { useProjectStore } from "../store/projectStore";
import { nameFromPrompt } from "../server/nameFromPrompt";

const profiles = new BehaviorProfiles();
const DEFAULT_BEHAVIOR_KEYS = ["hiker", "temperate", "mtn"];
const DEFAULT_START_POINT = { lat: 37.775754, lng: -119.348739 };
/** How long changes settle before the project is written to storage. */
const SAVE_DELAY_MS = 400;

// The map and stores are page-wide singletons, so each page load opens one
// project; StrictMode's second effect run must not load it twice.
let openedProjectId: string | null = null;

interface ContextMenuState {
  x: number;
  y: number;
  lngLat: { lng: number; lat: number };
}

const plain = (p?: { lng: number; lat: number } | null) =>
  p ? { lng: p.lng, lat: p.lat } : undefined;

/** The project's current state, read from the stores and the map. */
function snapshot(project: Project): Project {
  const app = useAppStore.getState();
  const chat = useChatStore.getState();
  const { title } = useProjectStore.getState();
  return {
    ...project,
    title: title || project.title,
    pendingPrompt: undefined,
    history: chat.history,
    items: chat.items,
    map: {
      ...saveMapObjects(app),
      behaviorHierarchy: app.behavior?.hierarchy,
      center: plain(searchMap.getLngLat()) ?? project.map.center,
    },
    stats: {
      missingSince: useSearchStatsStore.getState().missingSince ?? undefined,
      timeZone: useSearchStatsStore.getState().timeZone ?? undefined,
    },
  };
}

/** Names a search from its first message, the way a SAR team would. */
function nameSearch(prompt: string) {
  // Until the name comes back, and without AI credentials, the title is the
  // prompt's first sentence.
  useProjectStore.getState().setTitle(titleFromPrompt(prompt));
  nameFromPrompt(prompt)
    .then((name) => name && useProjectStore.getState().setTitle(name))
    .catch(() => undefined);
}

/**
 * Setting up the map by hand starts from a planning point in the middle of
 * the view, so the rings show at once; the planner drags it into place.
 */
function placeDefaultPoint() {
  searchMap.whenLoaded(() => {
    const center = searchMap.getLngLat();
    if (center && !useAppStore.getState().ippId) searchMap.setIPPMarker(center);
  });
}

/**
 * A search: the assistant on the left, the map on the right. Given no
 * projectId it opens a new search, which is saved (and given its own URL)
 * once it has a conversation or a planning point; with `intro` it opens with
 * the start dialog over it.
 */
export default function App({ projectId, intro = false }: { projectId: string | null; intro?: boolean }) {
  const setMapCenter = useAppStore((s) => s.setMapCenter);
  const hasIpp = useAppStore((s) => s.ippId !== null);
  const hasTravel = useAppStore((s) => s.travel !== null);
  const behavior = useAppStore((s) => s.behavior);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [controlSlot, setControlSlot] = useState<HTMLDivElement | null>(null);
  const activeModal = useUiStore((s) => s.activeModal);
  const setActiveModal = useUiStore((s) => s.setActiveModal);
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [mobileView, setMobileView] = useState<MobileView>("chat");
  const [startOpen, setStartOpen] = useState(false);
  const chatUsed = useChatStore((s) => s.items.length > 0);
  const chatResize = useResizableWidth();

  // Projects live in localStorage, so they're read after hydration.
  useEffect(() => {
    if (projectId) {
      setProject(getProject(projectId));
      return;
    }
    // Old share links carried the map in the URL (?ipp=…&dir=…&b=…): open
    // one as a new search with that map.
    const legacy = readUrlState();
    if (legacy.ipp) {
      setProject(
        newProject({
          map: {
            ipp: legacy.ipp,
            direction: legacy.direction,
            behaviorHierarchy: legacy.behaviorHierarchy,
          },
        }),
      );
      return;
    }
    setProject(newProject());
    if (intro) setStartOpen(true);
    else placeDefaultPoint();
  }, [projectId, intro]);

  // Once the page is rendered, restore the project's conversation and map,
  // then keep it saved.
  useEffect(() => {
    if (!project || openedProjectId === project.id) return;
    const loaded = project;
    openedProjectId = loaded.id;

    let current: Project = loaded;
    const { map: saved, pendingPrompt } = loaded;
    // A search started without a description is set up by hand: on phones,
    // open it on the map.
    const mapObjects = loadMapObjects(saved);
    if (!pendingPrompt && loaded.items.length === 0 && !mapObjects.ippId) setMobileView("map");
    useChatStore.getState().hydrate(loaded.history, loaded.items);
    // A search with no conversation yet keeps a name the planner gave it
    // when its first message comes.
    useProjectStore
      .getState()
      .hydrateTitle(
        loaded.title,
        !pendingPrompt && loaded.items.length === 0 && loaded.title !== UNTITLED,
      );
    useSearchStatsStore
      .getState()
      .hydrate(loaded.stats?.missingSince ?? null, loaded.stats?.timeZone ?? null);

    const behaviorKeys = saved.behaviorHierarchy ?? DEFAULT_BEHAVIOR_KEYS;
    const startPoint = saved.center ?? getIppPoint(mapObjects) ?? DEFAULT_START_POINT;
    setMapCenter(startPoint);
    searchMap.setBehavior(profiles.getClosestBehaviorByHierarchy(behaviorKeys));
    // The map draws the objects once it loads.
    useAppStore.getState().loadMapObjects(mapObjects);
    searchMap.on("move", () => setMapCenter(searchMap.getLngLat()));
    searchMap.load("map", startPoint);
    setControlSlot(searchMap.controlSlot);

    let timer: ReturnType<typeof setTimeout> | null = null;
    let isDragging = false;
    // A new search isn't saved until there's something in it, so opening
    // and leaving one adds nothing to the searches list.
    let persisted = projectId !== null;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      current = snapshot(current);
      if (!persisted) {
        if (!hasContent(current)) return;
        persisted = true;
        window.history.replaceState(null, "", projectPath(current.id));
      }
      saveProject(current);
    };
    const schedule = (touched: boolean) => {
      if (isDragging) return;
      if (touched) current = { ...current, updatedAt: Date.now() };
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, SAVE_DELAY_MS);
    };

    searchMap.on("marker:dragstart", () => {
      isDragging = true;
    });
    searchMap.on("marker:dragend", () => {
      isDragging = false;
      schedule(true);
    });
    searchMap.on("load", () => searchMap.map?.on("moveend", () => schedule(false)));
    useAppStore.subscribe((state, prev) => {
      if (
        state.objects !== prev.objects ||
        state.ippId !== prev.ippId ||
        state.travel !== prev.travel ||
        state.behavior !== prev.behavior
      ) {
        schedule(true);
      }
    });
    useChatStore.subscribe((state, prev) => {
      if (state.items !== prev.items || state.history !== prev.history) schedule(true);
    });
    useProjectStore.subscribe((state, prev) => {
      if (state.title !== prev.title) schedule(true);
    });
    useSearchStatsStore.subscribe((state, prev) => {
      if (state.missingSince !== prev.missingSince || state.timeZone !== prev.timeZone) {
        schedule(true);
      }
    });

    window.addEventListener("pagehide", flush);
    // A search opened from an old share link has its planning point already.
    if (!persisted && hasContent(current)) flush();

    // The project was just created from the home page: hand its first
    // message to the assistant, which sets up the map with its tools.
    if (pendingPrompt) {
      saveProject({ ...loaded, pendingPrompt: undefined });
      useChatStore.getState().send(pendingPrompt);
      nameSearch(pendingPrompt);
    } else if (loaded.items.length === 0) {
      // Not described yet: name it from the first message, if one comes.
      const unsubscribe = useChatStore.subscribe((state) => {
        // A canned suggestion says nothing about the search: wait for a
        // message the planner wrote.
        const first = state.items.find(
          (i) => i.kind === "user" && !START_SUGGESTIONS.includes(i.text),
        );
        if (first?.kind !== "user") return;
        unsubscribe();
        nameSearch(first.text);
      });
    }
  }, [project, projectId, setMapCenter]);

  // From the start dialog: the description goes to the assistant here, in
  // this search.
  const startWithPrompt = useCallback((prompt: string) => {
    setStartOpen(false);
    setMobileView("chat");
    useChatStore.getState().send(prompt);
  }, []);

  const skipStart = useCallback(() => {
    setStartOpen(false);
    setMobileView("map");
    placeDefaultPoint();
  }, []);

  const title = useProjectStore((s) => s.title);
  const titleEdited = useProjectStore((s) => s.titleEdited);
  useEffect(() => {
    if (title && (projectId || chatUsed || titleEdited)) document.title = `${title} · SARMapper`;
  }, [title, projectId, chatUsed, titleEdited]);

  // Keep the map filling its container as the panes resize.
  useEffect(() => {
    if (!project) return;
    const el = document.getElementById("map");
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => searchMap.resize());
    observer.observe(el);
    return () => observer.disconnect();
  }, [project]);

  useEffect(() => {
    const handler = (evt: any) => {
      setContextMenu({
        x: evt.point.x,
        y: evt.point.y,
        lngLat: { lng: evt.lngLat.lng, lat: evt.lngLat.lat },
      });
    };
    searchMap.on("contextmenu", handler);
    // Clicking a marker on the map opens it in the objects panel.
    const onObjectClick = (id: string) => useUiStore.getState().selectObject(id);
    searchMap.on("object:click", onObjectClick);
    const unsubscribe = useUiStore.subscribe((state, prev) => {
      if (state.selectedObjectId !== prev.selectedObjectId) searchMap.setSelectedObject(state.selectedObjectId);
    });
    return () => {
      searchMap.off("contextmenu", handler);
      searchMap.off("object:click", onObjectClick);
      unsubscribe();
    };
  }, []);

  const setBehaviorByKeys = useCallback((keys: string[]) => {
    const behavior = profiles.getClosestBehaviorByHierarchy(keys);
    searchMap.setBehavior(behavior);
  }, []);

  if (project === undefined) {
    return <div className="app" aria-busy="true" />;
  }

  if (project === null) {
    return (
      <div className="app items-center justify-center px-6 text-center">
        <h1 className="m-0 text-[20px] font-semibold text-ink">Search not found</h1>
        <p className="mt-2 mb-5 text-[14px] text-slate-warm max-w-sm leading-relaxed">
          Searches are saved in the browser they were created in. This one isn&apos;t
          in this browser, or it was deleted.
        </p>
        <a
          href="/"
          className="inline-flex items-center rounded-md bg-ink text-white px-3.5 py-2 text-[13px] font-medium no-underline hover:bg-charcoal"
        >
          Start a new search
        </a>
      </div>
    );
  }

  return (
    <div className="app">
      <Navbar
        mobileView={mobileView}
        setMobileView={setMobileView}
        setBehaviorByKeys={setBehaviorByKeys}
        activeModal={activeModal}
        setActiveModal={setActiveModal}
      />
      <div className="app-content relative">
        {/* The assistant starts as a slim column beside the map and widens
            into the main view once it's used. */}
        <div
          ref={chatResize.columnRef}
          style={chatResize.style}
          className={`relative min-w-0 flex-1 md:flex-none ${
            chatResize.width !== null
              ? "md:w-(--chat-w)"
              : chatUsed
                ? "md:w-[min(54%,760px)] lg:w-[min(52%,760px)]"
                : "md:w-[340px] lg:w-[360px]"
          } ${
            chatResize.dragging ? "" : "md:transition-[width] md:duration-300 md:ease-out"
          } ${mobileView === "chat" ? "flex" : "hidden"} md:flex flex-col`}
        >
          <ChatPanel />
          {/* Drag to resize the chat; double-click to restore its default. */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize assistant panel"
            aria-valuemin={MIN_CHAT_WIDTH}
            aria-valuemax={MAX_CHAT_WIDTH}
            aria-valuenow={chatResize.width ?? undefined}
            tabIndex={0}
            title="Drag to resize. Double-click to reset."
            {...chatResize.handleProps}
            className={`group absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none md:block focus-visible:outline-none`}
          >
            <span
              className={`absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 transition-colors ${
                chatResize.dragging
                  ? "bg-orange-brand"
                  : "bg-transparent group-hover:bg-aluminum group-focus-visible:bg-orange-brand"
              }`}
            />
          </div>
        </div>
        <div
          className={`map-container md:flex-1 md:min-w-0 md:border-l md:border-rule ${
            mobileView === "map" ? "block" : "hidden"
          } md:block`}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div id="map" />
          <MapSwitcher />
          {controlSlot && createPortal(<ExportMenu />, controlSlot)}
          <div className="absolute top-[158px] left-[10px] bottom-8 z-10 pointer-events-none flex flex-col items-start gap-2 [&>*]:pointer-events-auto [&>*]:min-h-0">
            <ObjectsPanel />
            <SimulationPanel />
            <SearchStatsPanel />
          </div>
          <SimulationDetails />
          <div className="absolute bottom-8 right-2.5 z-10 flex items-end gap-2">
            <BehaviorBadge
              behavior={behavior}
              onOpenDetails={() => setActiveModal("behavior")}
            />
            <Legend />
          </div>
          {contextMenu && (
            <MapContextMenu
              x={contextMenu.x}
              y={contextMenu.y}
              hasIpp={hasIpp}
              hasDirection={hasTravel}
              onAddMarker={() => {
                const id = useAppStore.getState().addMarker({ lngLat: contextMenu.lngLat });
                useUiStore.getState().selectObject(id);
              }}
              onPlaceIpp={() => searchMap.setIPPMarker(contextMenu.lngLat)}
              onPlaceDirection={() => searchMap.setTravelToward(contextMenu.lngLat)}
              onClose={() => setContextMenu(null)}
            />
          )}
        </div>
      </div>
      <StartDialog open={startOpen} onStart={startWithPrompt} onSkip={skipStart} />
    </div>
  );
}
