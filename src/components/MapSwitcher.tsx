import { useState, useRef, useEffect } from "react";
import { Check, Layers } from "lucide-react";
import searchMap from "../store/searchMap";
import {
  MAP_STYLES,
  DEFAULT_MAP_STYLE,
  type MapStyleId,
} from "../services/map/mapStyles";

export default function MapSwitcher() {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<MapStyleId>(DEFAULT_MAP_STYLE.id);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const select = (id: MapStyleId, url: string) => {
    setActiveId(id);
    searchMap.setMapStyle(url);
    setOpen(false);
  };

  return (
    <div
      ref={ref}
      className="absolute top-[116px] left-[10px] z-10 flex flex-col items-start"
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Map style"
        aria-expanded={open}
        className="map-surface flex items-center justify-center h-8 w-8 text-charcoal hover:text-ink cursor-pointer transition-colors"
      >
        <Layers size={16} strokeWidth={1.75} />
      </button>
      {open && (
        <div className="map-surface mt-1.5 p-1 min-w-[150px]">
          {MAP_STYLES.map((s) => (
            <button
              key={s.id}
              onClick={() => select(s.id, s.url)}
              className={`flex items-center justify-between gap-3 w-full text-left px-2.5 py-1.5 rounded-md text-[13px] transition-colors cursor-pointer hover:bg-silver-light ${
                activeId === s.id ? "text-ink font-medium" : "text-charcoal"
              }`}
            >
              {s.label}
              {activeId === s.id && (
                <Check size={14} strokeWidth={2} className="text-orange-brand" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
