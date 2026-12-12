import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { getDistance } from "geolib";
import { ChevronLeft, LocateFixed, MapPin, Plus, Trash2, X } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { useUiStore } from "../store/uiStore";
import searchMap from "../store/searchMap";
import {
  designationsOf,
  getIppPoint,
  getMarker,
  getTravelBearing,
  getTravelTarget,
  type MapObject,
  type MarkerObject,
} from "../services/mapObjects";
import { bearingBetween, normalizeBearing, type LatLng } from "../utils/initialSetup";
import { inputClass, secondaryButtonClass } from "./ui";

const iconButtonClass =
  "p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors";
const fieldClass = inputClass.replace("px-3 py-2 text-[14px]", "px-2 py-1 text-[13px]");
const labelClass = "block mb-1 text-[11px] font-medium text-slate-warm";

const cardinal = (deg: number) =>
  ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(normalizeBearing(deg) / 45) % 8];
const heading = (deg: number) => `${Math.round(deg)}° ${cardinal(deg)}`;

const round = (n: number, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits;
const formatLatLng = (p: LatLng) => `${round(p.lat)}, ${round(p.lng)}`;

function parseLatLng(text: string): LatLng | null {
  const [lat, lng] = text.split(",").map((x) => Number(x.trim()));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** "3.2 km NE": where a point lies from the IPP. */
function fromIpp(ipp: LatLng, p: LatLng) {
  const km = getDistance(ipp, p) / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km ${cardinal(bearingBetween(ipp, p))}`;
}

/** A text field that edits a value and commits it on Enter or blur. */
function CommitInput({
  value,
  onCommit,
  multiline = false,
  className = fieldClass,
  ...props
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  className?: string;
  "aria-label": string;
  placeholder?: string;
  inputMode?: "decimal";
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  const shared = {
    ...props,
    value: draft,
    onBlur: commit,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
  };
  if (multiline) return <textarea {...shared} rows={2} className={`${className} resize-y`} />;
  return (
    <input
      {...shared}
      className={className}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(value);
      }}
    />
  );
}

/** The marker's dot as drawn on the map. */
function Dot({ ipp }: { ipp: boolean }) {
  return (
    <span
      aria-hidden
      className={`shrink-0 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)] ${
        ipp ? "h-3 w-3 bg-orange-brand" : "h-2.5 w-2.5 bg-ink"
      }`}
    />
  );
}

type Role = "none" | "ipp" | "travel";

/** One choice for what the marker does in the search setup. */
function RoleSwitch({ marker }: { marker: MarkerObject }) {
  const designations = useAppStore(useShallow((s) => designationsOf(s, marker.id)));
  const hasIpp = useAppStore((s) => s.ippId !== null);
  const role: Role = designations.includes("ipp") ? "ipp" : designations.includes("travel") ? "travel" : "none";

  const choose = (next: Role) => {
    const store = useAppStore.getState();
    if (next === role) return;
    if (next === "none") {
      if (role === "ipp") store.designateIpp(null);
      else store.setTravel(null);
    }
    // Making the heading's target the IPP keeps the heading as a bearing.
    if (next === "ipp") store.designateIpp(marker.id);
    if (next === "travel") store.setTravel({ kind: "toward", markerId: marker.id });
  };

  const options: { id: Role; label: string; title: string; disabled?: boolean }[] = [
    { id: "none", label: "None", title: "An ordinary marker" },
    { id: "ipp", label: "IPP / LKP", title: "Initial planning point: the rings are drawn around it" },
    {
      id: "travel",
      label: "Heading to",
      title: !hasIpp ? "Set an IPP first" : role === "ipp" ? "The IPP can't be its own heading" : "The subject was heading here",
      disabled: !hasIpp || role === "ipp",
    },
  ];

  return (
    <div role="radiogroup" aria-label="Role" className="flex rounded-md bg-silver-light p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={role === o.id}
          disabled={o.disabled}
          title={o.title}
          onClick={() => choose(o.id)}
          className={`flex-1 h-6 rounded text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed disabled:text-aluminum ${
            role === o.id
              ? `bg-white shadow-sm ${o.id === "ipp" ? "text-orange-brand" : "text-ink"}`
              : "text-slate-warm hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The direction of travel, edited from the IPP. */
function HeadingField() {
  const state = useAppStore(useShallow((s) => ({ objects: s.objects, ippId: s.ippId, travel: s.travel })));
  const selectObject = useUiStore((s) => s.selectObject);
  const bearing = getTravelBearing(state);
  const target = getTravelTarget(state);

  return (
    <div>
      <label className={labelClass}>Direction of travel</label>
      <div className="flex items-center gap-1.5 text-[12px]">
        <CommitInput
          aria-label="Direction of travel bearing in degrees"
          placeholder="None"
          inputMode="decimal"
          className={`${fieldClass} w-14! shrink-0 tabular-nums`}
          value={bearing === null ? "" : String(Math.round(bearing))}
          onCommit={(text) => {
            const { setTravel } = useAppStore.getState();
            if (!text.trim()) return setTravel(null);
            const deg = Number(text.replace(/°/g, ""));
            if (Number.isFinite(deg)) setTravel({ kind: "bearing", bearing: deg });
          }}
        />
        <span className="min-w-0 truncate text-charcoal">
          {bearing === null ? "°, or drag the arrow" : `° ${cardinal(bearing)}`}
          {target && (
            <>
              {" toward "}
              <button
                onClick={() => selectObject(target.id)}
                className="font-medium text-ink hover:underline underline-offset-2 cursor-pointer"
              >
                {target.name}
              </button>
            </>
          )}
        </span>
        {state.travel && (
          <button
            onClick={() => searchMap.clearTravel()}
            aria-label="Clear direction of travel"
            title="Clear direction of travel"
            className={`${iconButtonClass} ml-auto`}
          >
            <X size={12} strokeWidth={2} />
          </button>
        )}
      </div>
    </div>
  );
}

function MarkerEditor({ marker }: { marker: MarkerObject }) {
  const isIpp = useAppStore((s) => s.ippId === marker.id);
  const selectObject = useUiStore((s) => s.selectObject);
  const setOpen = useUiStore((s) => s.setObjectsPanelOpen);
  const update = useAppStore.getState().updateObject;

  return (
    <>
      <div className="flex items-center gap-1 pl-1.5 pr-2 pt-2 pb-1.5">
        <button onClick={() => selectObject(null)} aria-label="Back to map objects" className={iconButtonClass}>
          <ChevronLeft size={15} strokeWidth={1.75} />
        </button>
        <Dot ipp={isIpp} />
        <CommitInput
          aria-label="Marker name"
          className="min-w-0 flex-1 rounded px-1 py-0.5 text-[13px] font-semibold text-ink bg-transparent outline-none hover:bg-silver-light focus:bg-white focus:ring-1 focus:ring-rule-strong"
          value={marker.name}
          onCommit={(name) => update(marker.id, { name })}
        />
        <button
          onClick={() => searchMap.flyTo(marker.lngLat)}
          aria-label="Go to marker"
          title="Go to marker"
          className={iconButtonClass}
        >
          <LocateFixed size={14} strokeWidth={1.75} />
        </button>
        <button
          onClick={() => {
            useAppStore.getState().removeObject(marker.id);
            selectObject(null);
          }}
          aria-label="Delete marker"
          title="Delete marker"
          className={`${iconButtonClass} hover:text-orange-brand!`}
        >
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
        <button onClick={() => setOpen(false)} aria-label="Close map objects" className={iconButtonClass}>
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>
      <div className="px-3 pb-3 space-y-2.5">
        <RoleSwitch marker={marker} />
        {isIpp && <HeadingField />}
        <div>
          <label className={labelClass}>Coordinates (lat, lng)</label>
          <CommitInput
            aria-label="Marker coordinates (lat, lng)"
            className={`${fieldClass} font-mono tabular-nums`}
            value={formatLatLng(marker.lngLat)}
            onCommit={(text) => {
              const lngLat = parseLatLng(text);
              if (lngLat) update(marker.id, { lngLat });
            }}
          />
        </div>
        <CommitInput
          multiline
          aria-label="Marker notes"
          placeholder="Notes"
          value={marker.notes ?? ""}
          onCommit={(notes) => update(marker.id, { notes })}
        />
      </div>
    </>
  );
}

/** One line per object: its name, and its role or where it lies from the IPP. */
function ObjectRow({ object }: { object: MapObject }) {
  const selectObject = useUiStore((s) => s.selectObject);
  const note = useAppStore((s) => {
    const designations = designationsOf(s, object.id);
    if (designations.includes("ipp")) {
      const bearing = getTravelBearing(s);
      return bearing === null ? "IPP" : `IPP · ${heading(bearing)}`;
    }
    const ipp = getIppPoint(s);
    const where = ipp ? fromIpp(ipp, object.lngLat) : "";
    if (designations.includes("travel")) return where ? `Heading · ${where}` : "Heading";
    return where;
  });
  const isIpp = useAppStore((s) => s.ippId === object.id);

  return (
    <li>
      <button
        onClick={() => selectObject(object.id)}
        className="flex w-full items-center gap-2 h-8 px-2 rounded-md text-left hover:bg-silver-light cursor-pointer"
      >
        <Dot ipp={isIpp} />
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{object.name}</span>
        {note && (
          <span className={`shrink-0 text-[11px] tabular-nums ${isIpp ? "text-orange-brand" : "text-warm-gray"}`}>
            {note}
          </span>
        )}
      </button>
    </li>
  );
}

function ObjectList() {
  const objects = useAppStore((s) => s.objects);
  const hasIpp = useAppStore((s) => s.ippId !== null);
  const setOpen = useUiStore((s) => s.setObjectsPanelOpen);
  const selectObject = useUiStore((s) => s.selectObject);

  const addMarker = () => {
    const center = searchMap.getLngLat();
    if (!center) return;
    selectObject(useAppStore.getState().addMarker({ lngLat: { lat: center.lat, lng: center.lng } }));
  };

  return (
    <>
      <div className="flex items-center justify-between px-3 pt-2.5 pb-1.5">
        <div className="text-[13px] font-semibold text-ink whitespace-nowrap">Map objects</div>
        <div className="flex items-center gap-1 -mr-1">
          <button
            onClick={addMarker}
            className={`${secondaryButtonClass} px-2 py-0.5 text-[12px]`}
            title="Add a marker at the center of the map"
          >
            <Plus size={13} strokeWidth={2} />
            Marker
          </button>
          <button onClick={() => setOpen(false)} aria-label="Close map objects" className={iconButtonClass}>
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="px-1 pb-1.5">
        {objects.length > 0 && (
          <ul className="m-0 p-0 list-none">
            {objects.map((o) => (
              <ObjectRow key={o.id} object={o} />
            ))}
          </ul>
        )}
        {(objects.length === 0 || !hasIpp) && (
          <p className="m-0 px-2 pt-1 pb-1.5 text-[12px] text-slate-warm leading-snug">
            {objects.length === 0
              ? "Mark trailheads, vehicles, clues and other places. Right-click or long-press the map to add one where you point."
              : "No IPP set. Open a marker to make it the IPP."}
          </p>
        )}
      </div>
    </>
  );
}

/**
 * Map objects: a list of the markers on the map, and an editor for one of
 * them, where it can be made the IPP or the place the subject was heading
 * toward. Other kinds of objects (lines, areas) will list here too.
 */
export default function ObjectsPanel() {
  const open = useUiStore((s) => s.objectsPanelOpen);
  const setOpen = useUiStore((s) => s.setObjectsPanelOpen);
  const selectedId = useUiStore((s) => s.selectedObjectId);
  const selected = useAppStore((s) => getMarker(s, selectedId));

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Open map objects"
        title="Map objects"
        className="shrink-0 flex items-center justify-center h-8 w-8 map-surface text-charcoal hover:text-ink cursor-pointer transition-colors"
      >
        <MapPin size={16} strokeWidth={1.75} />
      </button>
    );
  }

  return (
    <section
      aria-label="Map objects"
      className="map-surface w-[280px] max-w-[calc(100vw-20px)] min-h-0 shrink overflow-y-auto"
    >
      {selected ? <MarkerEditor key={selected.id} marker={selected} /> : <ObjectList />}
    </section>
  );
}
