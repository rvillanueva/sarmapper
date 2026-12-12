import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Crosshair, MapPin, Navigation } from "lucide-react";

interface Props {
  x: number;
  y: number;
  hasIpp: boolean;
  hasDirection: boolean;
  onAddMarker: () => void;
  onPlaceIpp: () => void;
  onPlaceDirection: () => void;
  onClose: () => void;
}

const MENU_OFFSET = 4;

const itemClass =
  "flex items-center gap-2.5 w-full text-left px-2.5 py-2.5 sm:py-1.5 rounded-md text-[13px] text-ink hover:bg-silver-light cursor-pointer";

export default function MapContextMenu({
  x,
  y,
  hasIpp,
  hasDirection,
  onAddMarker,
  onPlaceIpp,
  onPlaceDirection,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + MENU_OFFSET, top: y + MENU_OFFSET });

  useLayoutEffect(() => {
    const node = ref.current;
    const parent = node?.offsetParent as HTMLElement | null;
    if (!node || !parent) return;
    const menuRect = node.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    let left = x + MENU_OFFSET;
    let top = y + MENU_OFFSET;
    if (left + menuRect.width > parentRect.width - 8) {
      left = Math.max(8, x - menuRect.width - MENU_OFFSET);
    }
    if (top + menuRect.height > parentRect.height - 8) {
      top = Math.max(8, y - menuRect.height - MENU_OFFSET);
    }
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Map actions"
      className="sar-map-context-menu absolute z-20 min-w-[210px] bg-white rounded-lg p-1 shadow-[0_12px_32px_-8px_rgba(26,24,22,0.25),0_0_0_1px_var(--plk-rule-med)]"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        role="menuitem"
        onClick={() => {
          onAddMarker();
          onClose();
        }}
        className={itemClass}
      >
        <MapPin size={15} strokeWidth={1.75} className="text-ink" />
        Add marker here
      </button>
      <button
        role="menuitem"
        onClick={() => {
          onPlaceIpp();
          onClose();
        }}
        className={itemClass}
      >
        <Crosshair size={15} strokeWidth={1.75} className="text-orange-brand" />
        {hasIpp ? "Move IPP / LKP here" : "Place IPP / LKP here"}
      </button>
      {hasIpp && (
        <button
          role="menuitem"
          onClick={() => {
            onPlaceDirection();
            onClose();
          }}
          className={itemClass}
        >
          <Navigation size={15} strokeWidth={1.75} className="text-slate-warm" />
          {hasDirection ? "Move direction of travel here" : "Set direction of travel here"}
        </button>
      )}
    </div>
  );
}
