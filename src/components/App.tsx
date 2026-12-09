"use client";

import { useEffect, useCallback, useState } from "react";
import "./App.css";
import Navbar, { type MobileView } from "./Navbar";
import MapSwitcher from "./MapSwitcher";
import Legend from "./Legend";
import BehaviorBadge from "./BehaviorBadge";
import MapContextMenu from "./MapContextMenu";
import SimulationPanel from "./SimulationPanel";
import ChatPanel from "./ChatPanel";
import "mapbox-gl/dist/mapbox-gl.css";
import { useAppStore } from "../store/appStore";
import { useUiStore } from "../store/uiStore";
import { useChatStore } from "../store/chatStore";
import searchMap from "../store/searchMap";
import BehaviorProfiles from "../services/statistics/StatisticalBehaviorProfiles";
import { getProject, saveProject, type Project } from "../store/projects";
import { useProjectStore } from "../store/projectStore";
import { describeLocation } from "../server/describeLocation";
import { getDistance } from "geolib";

const profiles = new BehaviorProfiles();
const DEFAULT_BEHAVIOR_KEYS = ["hiker", "temperate", "mtn"];
const DEFAULT_START_POINT = { lat: 37.775754, lng: -119.348739 };
/** How long changes settle before the project is written to storage. */
const SAVE_DELAY_MS = 400;
/** How long the last known point rests before the search is renamed. */
const NAME_DELAY_MS = 1200;
/** A search keeps its name until its point moves farther than this. */
const RENAME_DISTANCE_M = 2000;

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
  const { title, titlePoint } = useProjectStore.getState();
  return {
    ...project,
    title: title || project.title,
    titlePoint,
    pendingPrompt: undefined,
    history: chat.history,
    items: chat.items,
    map: {
      ipp: plain(app.markers.byId.ipp?.lngLat),
      direction: plain(app.markers.byId.direction?.lngLat),
      behaviorHierarchy: app.behavior?.hierarchy,
      center: plain(searchMap.getLngLat()) ?? project.map.center,
    },
  };
}

export default function App({ projectId }: { projectId: string }) {
  const setMapCenter = useAppStore((s) => s.setMapCenter);
  const ipp = useAppStore((s) => s.markers.byId.ipp);
  const direction = useAppStore((s) => s.markers.byId.direction);
  const behavior = useAppStore((s) => s.behavior);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const activeModal = useUiStore((s) => s.activeModal);
  const setActiveModal = useUiStore((s) => s.setActiveModal);
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [mobileView, setMobileView] = useState<MobileView>("chat");

  // Projects live in localStorage, so they're read after hydration.
  useEffect(() => {
    setProject(getProject(projectId));
  }, [projectId]);

  // Once the page is rendered, restore the project's conversation and map,
  // then keep it saved.
  useEffect(() => {
    if (!project || openedProjectId === project.id) return;
    const loaded = project;
    openedProjectId = loaded.id;

    let current: Project = loaded;
    const { map: saved, pendingPrompt } = loaded;
    useChatStore.getState().hydrate(loaded.history, loaded.items);
    useProjectStore.getState().setTitle(loaded.title, loaded.titlePoint);

    const behaviorKeys = saved.behaviorHierarchy ?? DEFAULT_BEHAVIOR_KEYS;
    const startPoint = saved.center ?? saved.ipp ?? DEFAULT_START_POINT;
    setMapCenter(startPoint);
    searchMap.setBehavior(profiles.getClosestBehaviorByHierarchy(behaviorKeys));
    searchMap.on("load", () => {
      if (saved.ipp) searchMap.setIPPMarker(saved.ipp);
      if (saved.direction) searchMap.setDestinationMarker(saved.direction);
    });
    searchMap.on("move", () => setMapCenter(searchMap.getLngLat()));
    searchMap.load("map", startPoint);

    let timer: ReturnType<typeof setTimeout> | null = null;
    let isDragging = false;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      current = snapshot(current);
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
      if (state.markers !== prev.markers || state.behavior !== prev.behavior) schedule(true);
    });
    useChatStore.subscribe((state, prev) => {
      if (state.items !== prev.items || state.history !== prev.history) schedule(true);
    });
    useProjectStore.subscribe((state, prev) => {
      if (state.title !== prev.title) schedule(true);
    });

    // Name the search after where its last known point is, once the point
    // settles somewhere new. A name the assistant gives (place_name on
    // set_last_known_point) counts too, so it isn't replaced by a lookup.
    let nameTimer: ReturnType<typeof setTimeout> | null = null;
    const nameFromLocation = () => {
      if (nameTimer) clearTimeout(nameTimer);
      nameTimer = setTimeout(async () => {
        const point = plain(useAppStore.getState().markers.byId.ipp?.lngLat);
        const named = useProjectStore.getState().titlePoint;
        if (!point || (named && getDistance(named, point) < RENAME_DISTANCE_M)) return;
        const name = await describeLocation(point.lat, point.lng).catch(() => null);
        // Skip if the point moved or the search was named while waiting.
        const now = plain(useAppStore.getState().markers.byId.ipp?.lngLat);
        if (!name || !now || getDistance(now, point) > 50) return;
        if (useProjectStore.getState().titlePoint !== named) return;
        useProjectStore.getState().setTitle(name, point);
      }, NAME_DELAY_MS);
    };
    useAppStore.subscribe((state, prev) => {
      if (state.markers.byId.ipp?.lngLat !== prev.markers.byId.ipp?.lngLat) nameFromLocation();
    });
    window.addEventListener("pagehide", flush);

    // The project was just created from the home page: hand its first
    // message to the assistant, which sets up the map with its tools.
    if (pendingPrompt) {
      saveProject({ ...loaded, pendingPrompt: undefined });
      useChatStore.getState().send(pendingPrompt);
    }
  }, [project, setMapCenter]);

  const title = useProjectStore((s) => s.title);
  useEffect(() => {
    if (title) document.title = `${title} · SARMapper`;
  }, [title]);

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
    return () => {
      searchMap.off("contextmenu", handler);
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
        <div
          className={`min-w-0 flex-1 ${mobileView === "chat" ? "flex" : "hidden"} md:flex flex-col`}
        >
          <ChatPanel />
        </div>
        <div
          className={`map-container md:flex-none md:w-[46%] lg:w-[48%] md:border-l md:border-rule ${
            mobileView === "map" ? "block" : "hidden"
          } md:block`}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div id="map" />
          <MapSwitcher />
          <div className="absolute top-[158px] left-[10px] bottom-8 z-10 pointer-events-none flex flex-col items-start [&>*]:pointer-events-auto">
            <SimulationPanel />
          </div>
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
              hasIpp={Boolean(ipp)}
              hasDirection={Boolean(direction)}
              onPlaceIpp={() => searchMap.setIPPMarker(contextMenu.lngLat)}
              onPlaceDirection={() =>
                searchMap.setDestinationMarker(contextMenu.lngLat)
              }
              onClose={() => setContextMenu(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
