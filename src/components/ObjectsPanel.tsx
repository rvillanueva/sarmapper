import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  ChevronDown,
  Crosshair,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "../store/appStore";
import { useUiStore } from "../store/uiStore";
import searchMap from "../store/searchMap";
import {
  DESIGNATION_LABELS,
  designationsOf,
  getTravelBearing,
  getTravelTarget,
  type MapObject,
  type MarkerObject,
} from "../services/mapObjects";
import { normalizeBearing, type LatLng } from "../utils/initialSetup";
import { ghostButtonClass, inputClass, secondaryButtonClass } from "./ui";

const iconButtonClass =
  "p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors";
const smallInputClass = inputClass.replace("px-3 py-2 text-[14px]", "px-2 py-1 text-[13px]");
const smallButtonClass = `${secondaryButtonClass} px-2 py-1 text-[12px]`;

const cardinal = (deg: number) =>
  ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(normalizeBearing(deg) / 45) % 8];

const round = (n: number, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits;
const formatLatLng = (p: LatLng) => `${round(p.lat)}, ${round(p.lng)}`;

function parseLatLng(text: string): LatLng | null {
  const [lat, lng] = text.split(",").map((x) => Number(x.trim()));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** A text field that edits a value and commits it on Enter or blur. */
function CommitInput({
  value,
  onCommit,
  multiline = false,
  ...props
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  "aria-label": string;
  placeholder?: string;
  className?: string;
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
  if (multiline) {
    return <textarea {...shared} rows={2} className={`${smallInputClass} resize-y ${props.className ?? ""}`} />;
  }
  return (
    <input
      {...shared}
      className={`${smallInputClass} ${props.className ?? ""}`}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(value);
      }}
    />
  );
}

function Badge({
  children,
  tone = "orange",
  title,
}: {
  children: React.ReactNode;
  tone?: "orange" | "ink";
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`shrink-0 text-[10px] font-medium rounded-full px-1.5 py-0.5 leading-none ${
        tone === "orange" ? "text-orange-brand bg-orange-brand/10" : "text-charcoal bg-silver-light"
      }`}
    >
      {children}
    </span>
  );
}

/** The IPP and direction of travel, the two inputs the rings and simulation use. */
function SearchSetup() {
  const state = useAppStore(useShallow((s) => ({ objects: s.objects, ippId: s.ippId, travel: s.travel })));
  const selectObject = useUiStore((s) => s.selectObject);
  const ipp = state.objects.find((o) => o.id === state.ippId);
  const bearing = getTravelBearing(state);
  const target = getTravelTarget(state);

  return (
    <dl className="m-0 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[12px]">
      <dt className="text-slate-warm">IPP / LKP</dt>
      <dd className="m-0 min-w-0">
        {ipp ? (
          <button
            onClick={() => selectObject(ipp.id)}
            className="max-w-full truncate text-ink font-medium hover:underline underline-offset-2 cursor-pointer"
          >
            {ipp.name}
          </button>
        ) : (
          <span className="text-warm-gray">Not set. Designate a marker below.</span>
        )}
      </dd>
      <dt className="text-slate-warm">Heading</dt>
      <dd className="m-0 min-w-0 flex items-center gap-1.5">
        {!ipp ? (
          <span className="text-warm-gray">Needs an IPP</span>
        ) : (
          <>
            <CommitInput
              aria-label="Direction of travel bearing in degrees"
              placeholder="None"
              inputMode="decimal"
              className="w-14! shrink-0 tabular-nums"
              value={bearing === null ? "" : String(Math.round(bearing))}
              onCommit={(text) => {
                const { setTravel } = useAppStore.getState();
                if (!text.trim()) return setTravel(null);
                const deg = Number(text.replace(/°/g, ""));
                if (Number.isFinite(deg)) setTravel({ kind: "bearing", bearing: deg });
              }}
            />
            <span className="min-w-0 truncate text-charcoal">
              {bearing === null ? "°" : `° ${cardinal(bearing)}`}
              {target && (
                <>
                  {" toward "}
                  <button
                    onClick={() => selectObject(target.id)}
                    className="text-ink font-medium hover:underline underline-offset-2 cursor-pointer"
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
          </>
        )}
      </dd>
    </dl>
  );
}

function MarkerDetails({ marker }: { marker: MarkerObject }) {
  const designations = useAppStore(useShallow((s) => designationsOf(s, marker.id)));
  const hasIpp = useAppStore((s) => s.ippId !== null);
  const mapCenter = useAppStore((s) => s.mapCenter);
  const store = useAppStore.getState();
  const isIpp = designations.includes("ipp");
  const isTarget = designations.includes("travel");

  return (
    <div className="space-y-2 pt-2">
      <CommitInput
        aria-label="Marker name"
        value={marker.name}
        onCommit={(name) => store.updateObject(marker.id, { name })}
      />
      <CommitInput
        aria-label="Marker coordinates (lat, lng)"
        className="font-mono tabular-nums"
        value={formatLatLng(marker.lngLat)}
        onCommit={(text) => {
          const lngLat = parseLatLng(text);
          if (lngLat) store.updateObject(marker.id, { lngLat });
        }}
      />
      <CommitInput
        multiline
        aria-label="Marker notes"
        placeholder="Notes"
        value={marker.notes ?? ""}
        onCommit={(notes) => store.updateObject(marker.id, { notes })}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          onClick={() => store.designateIpp(isIpp ? null : marker.id)}
          aria-pressed={isIpp}
          title="Initial planning point / last known point: the rings are drawn around it"
          className={`${smallButtonClass} ${isIpp ? "border-orange-brand! text-orange-brand!" : ""}`}
        >
          <Crosshair size={13} strokeWidth={1.75} />
          {isIpp ? "Unset IPP" : "Set as IPP"}
        </button>
        {!isIpp && (
          <button
            onClick={() => store.setTravel(isTarget ? null : { kind: "toward", markerId: marker.id })}
            aria-pressed={isTarget}
            disabled={!hasIpp}
            title={hasIpp ? "The subject was heading toward this marker" : "Set an IPP first"}
            className={`${smallButtonClass} ${isTarget ? "border-orange-brand! text-orange-brand!" : ""}`}
          >
            <Navigation size={13} strokeWidth={1.75} />
            {isTarget ? "Not heading here" : "Heading toward"}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button onClick={() => searchMap.flyTo(marker.lngLat)} className={smallButtonClass}>
          <LocateFixed size={13} strokeWidth={1.75} />
          Go to
        </button>
        {mapCenter && (
          <button
            onClick={() => store.updateObject(marker.id, { lngLat: { lat: mapCenter.lat, lng: mapCenter.lng } })}
            className={smallButtonClass}
          >
            <Crosshair size={13} strokeWidth={1.75} />
            Move to center
          </button>
        )}
        <button
          onClick={() => store.removeObject(marker.id)}
          className={`${ghostButtonClass} ml-auto px-2 py-1 text-[12px] hover:text-orange-brand!`}
        >
          <Trash2 size={13} strokeWidth={1.75} />
          Delete
        </button>
      </div>
    </div>
  );
}

function ObjectRow({ object }: { object: MapObject }) {
  const selected = useUiStore((s) => s.selectedObjectId === object.id);
  const selectObject = useUiStore((s) => s.selectObject);
  const designations = useAppStore(useShallow((s) => designationsOf(s, object.id)));
  const isIpp = designations.includes("ipp");

  return (
    <li className={`rounded-md px-2 py-1.5 ${selected ? "bg-snow ring-1 ring-rule-med" : ""}`}>
      <button
        onClick={() => selectObject(selected ? null : object.id)}
        aria-expanded={selected}
        className="flex w-full items-center gap-2 text-left cursor-pointer"
      >
        <span
          aria-hidden
          className={`shrink-0 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)] ${
            isIpp ? "h-3 w-3 bg-orange-brand" : "h-2.5 w-2.5 bg-ink"
          }`}
        />
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{object.name}</span>
        {designations.map((d) => (
          <Badge key={d} tone={d === "ipp" ? "orange" : "ink"} title={DESIGNATION_LABELS[d]}>
            {d === "ipp" ? "IPP" : "Heading"}
          </Badge>
        ))}
        <ChevronDown
          size={13}
          className={`shrink-0 text-warm-gray transition-transform ${selected ? "rotate-180" : ""}`}
        />
      </button>
      {selected && object.type === "marker" && <MarkerDetails marker={object} />}
    </li>
  );
}

/**
 * Map objects: the markers on the map, and which of them set up the search
 * (the IPP and the place the subject was heading toward). Other kinds of
 * objects (lines, areas) will list here too.
 */
export default function ObjectsPanel() {
  const open = useUiStore((s) => s.objectsPanelOpen);
  const setOpen = useUiStore((s) => s.setObjectsPanelOpen);
  const selectObject = useUiStore((s) => s.selectObject);
  const objects = useAppStore((s) => s.objects);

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

  const addMarker = () => {
    const center = searchMap.getLngLat();
    if (!center) return;
    const id = useAppStore.getState().addMarker({ lngLat: { lat: center.lat, lng: center.lng } });
    selectObject(id);
  };

  return (
    <section
      aria-label="Map objects"
      className="map-surface w-[280px] max-w-[calc(100vw-20px)] min-h-0 shrink overflow-y-auto"
    >
      <div className="flex items-center justify-between px-3 pt-2.5 pb-2">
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

      <div className="px-3 pb-3 space-y-3">
        <SearchSetup />
        <div className="border-t border-rule pt-2">
          {objects.length === 0 ? (
            <p className="m-0 text-[12px] text-slate-warm leading-snug">
              Mark trailheads, vehicles, clues and other places. Right-click or long-press the map
              to add one where you point.
            </p>
          ) : (
            <ul className="m-0 -mx-2 p-0 list-none space-y-0.5">
              {objects.map((o) => (
                <ObjectRow key={o.id} object={o} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
