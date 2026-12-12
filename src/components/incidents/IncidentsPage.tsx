"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Map as MapIcon } from "lucide-react";
import "mapbox-gl/dist/mapbox-gl.css";
import mapboxgl from "../../services/mapboxgl";
import { DEFAULT_MAP_STYLE } from "../../services/map/mapStyles";
import IncidentsLayer, {
  INCIDENT_COLORS,
} from "../../services/incidents/IncidentsLayer";
import { incidents, getIncidentById } from "../../services/incidents/incidents";
import { secondaryButtonClass } from "../ui";
import IncidentList from "./IncidentList";
import IncidentDetail from "./IncidentDetail";

const ID_PARAM = "id";

function readSelectedId(): string | null {
  const id = new URLSearchParams(window.location.search).get(ID_PARAM);
  return getIncidentById(id)?.id ?? null;
}

function writeSelectedId(id: string | null) {
  const params = new URLSearchParams(window.location.search);
  if (id) params.set(ID_PARAM, id);
  else params.delete(ID_PARAM);
  const search = params.toString();
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${search ? `?${search}` : ""}`,
  );
}

export default function IncidentsPage() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const layerRef = useRef<IncidentsLayer | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = getIncidentById(selectedId);

  const select = useCallback(
    (id: string | null, { focus = true }: { focus?: boolean } = {}) => {
      const incident = getIncidentById(id);
      setSelectedId(incident?.id ?? null);
      writeSelectedId(incident?.id ?? null);
      layerRef.current?.setSelected(incident?.id ?? null);
      if (incident && focus) layerRef.current?.focus(incident);
      panel.current?.scrollTo({ top: 0 });
    },
    [],
  );

  useEffect(() => {
    if (!mapContainer.current) return;
    const initialId = readSelectedId();
    const initial = getIncidentById(initialId);
    setSelectedId(initialId);

    const map = new mapboxgl.Map({
      container: mapContainer.current,
      style: DEFAULT_MAP_STYLE.url,
      center: initial ? [initial.lkp.lng, initial.lkp.lat] : [-40, 35],
      zoom: initial ? 10 : 1.4,
    });
    map.addControl(new mapboxgl.NavigationControl(), "top-left");

    const layer = new IncidentsLayer(incidents);
    layer.selectedId = initialId;
    layer.onSelect = (id) => select(id, { focus: false });
    layerRef.current = layer;
    map.on("load", () => {
      layer.addTo(map);
      if (initial) layer.focus(initial, { animate: false });
    });

    return () => {
      layerRef.current = null;
      map.remove();
    };
  }, [select]);

  return (
    <div className="flex h-dvh w-full flex-col bg-white">
      <nav className="z-50 flex h-12 shrink-0 items-center justify-between border-b border-rule bg-white pl-4 pr-2 sm:pl-5 sm:pr-3">
        <h1 className="m-0 min-w-0">
          <Link
            href="/"
            aria-label="SARMapper"
            className="flex min-w-0 cursor-pointer items-center gap-2 no-underline"
          >
            <img
              src="/sarmapper-logo-compact.svg"
              alt=""
              aria-hidden="true"
              className="h-6 w-auto"
            />
            <img
              src="/sarmapper-wordmark.svg"
              alt=""
              aria-hidden="true"
              className="hidden sm:block h-[16px] w-auto"
            />
          </Link>
        </h1>
        {/* A full page load: the planning map reads its state from the URL on load. */}
        <a href="/" className={`${secondaryButtonClass} no-underline`}>
          <MapIcon size={14} strokeWidth={1.75} />
          Planning map
        </a>
      </nav>

      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <aside
          ref={panel}
          aria-label={selected ? "Incident details" : "Incident list"}
          className="h-[55%] shrink-0 overflow-y-auto border-t border-rule md:h-auto md:w-[380px] md:border-t-0 md:border-r"
        >
          {selected ? (
            <IncidentDetail incident={selected} onBack={() => select(null)} />
          ) : (
            <IncidentList incidents={incidents} onSelect={(id) => select(id)} />
          )}
        </aside>

        <div className="relative min-h-0 min-w-0 flex-1">
          <div ref={mapContainer} className="h-full w-full" />
          <div className="map-surface absolute right-2 bottom-7 z-10 hidden p-3 md:block">
            <ul className="m-0 list-none space-y-2 p-0 text-[12.5px] leading-snug text-charcoal">
              <li className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 shrink-0 rounded-full bg-white"
                  style={{ border: `2.5px solid ${INCIDENT_COLORS.deceased}` }}
                />
                Last known point
              </li>
              <li className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 shrink-0 rounded-full"
                  style={{ background: INCIDENT_COLORS.alive }}
                />
                Found alive
              </li>
              <li className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 shrink-0 rounded-full"
                  style={{ background: INCIDENT_COLORS.deceased }}
                />
                Found deceased
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
