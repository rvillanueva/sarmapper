import { useState, useEffect } from 'react';
import { Crosshair, LocateFixed, Plus, X } from 'lucide-react';
import LngLat from '../services/LngLat';
import { ghostButtonClass, inputClass, primaryButtonClass, secondaryButtonClass } from './ui';

function parseLatLngString(str: string) {
  const split = str.split(',');
  const lng = Number(split[1]);
  const lat = Number(split[0]);
  if (!isNaN(lat) && !isNaN(lng)) {
    return { lng, lat };
  }
  return null;
}

function roundToPrecision(value: number, precision = 0) {
  const multiplier = Math.pow(10, precision);
  return Math.round(value * multiplier) / multiplier;
}

function coordinatesToString(coords: any) {
  coords = new LngLat(coords).toJSON();
  return `${roundToPrecision(coords.lat, 6)}, ${roundToPrecision(coords.lng, 6)}`;
}

interface MarkerManagerProps {
  name: string;
  lngLat: any;
  setLngLat: (lngLat: any) => void;
  remove: () => void;
  flyTo: (lngLat: any) => void;
  mapLngLat: any;
}

export default function MarkerManager({ name, lngLat, setLngLat, remove, flyTo, mapLngLat }: MarkerManagerProps) {
  const [lngLatInput, setLngLatInput] = useState(() =>
    lngLat ? coordinatesToString(lngLat) : ''
  );
  const [lngLatInputIsDirty, setLngLatInputIsDirty] = useState(false);

  useEffect(() => {
    if (lngLat) {
      setLngLatInput(coordinatesToString(lngLat));
      setLngLatInputIsDirty(false);
    }
  }, [lngLat]);

  function handleInputChange(str: string) {
    setLngLatInput(str);
    setLngLatInputIsDirty(true);
  }

  function setLngLatFromInput() {
    const parsed = parseLatLngString(lngLatInput);
    if (parsed) {
      setLngLat(parsed);
    } else {
      setLngLatInput(lngLat ? coordinatesToString(lngLat) : '');
      setLngLatInputIsDirty(false);
    }
  }

  return (
    <div className="rounded-lg border border-rule-med p-3.5">
      <div className="flex items-center justify-between mb-2.5">
        <div className="text-[13px] font-medium text-ink">{name}</div>
        {lngLat && (
          <button
            onClick={remove}
            className={`${ghostButtonClass} -my-1 -mr-1.5 px-2 py-1 text-[12px]`}
          >
            <X size={13} strokeWidth={2} />
            Clear
          </button>
        )}
      </div>
      {lngLat ? (
        <div className="space-y-2">
          <form
            className="flex items-center gap-2"
            onSubmit={(evt) => {
              evt.preventDefault();
              setLngLatFromInput();
            }}
          >
            <input
              aria-label={`${name} coordinates`}
              className={`${inputClass} flex-1 font-mono tabular-nums`}
              value={lngLatInput}
              onChange={(evt) => handleInputChange(evt.target.value)}
            />
            {lngLatInputIsDirty && (
              <button type="submit" className={primaryButtonClass}>
                Update
              </button>
            )}
          </form>
          <div className="flex items-center gap-2">
            <button onClick={() => setLngLat(mapLngLat)} className={secondaryButtonClass}>
              <Crosshair size={14} strokeWidth={1.75} />
              Move to map center
            </button>
            <button onClick={() => flyTo(lngLat)} className={secondaryButtonClass}>
              <LocateFixed size={14} strokeWidth={1.75} />
              Go to
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setLngLat(mapLngLat)} className={secondaryButtonClass}>
          <Plus size={14} strokeWidth={2} />
          Add at map center
        </button>
      )}
    </div>
  );
}
