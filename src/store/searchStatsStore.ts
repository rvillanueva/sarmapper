import { create } from "zustand";
import { useAppStore } from "./appStore";
import { useSimulationStore } from "./simulationStore";
import { fetchWeather, type WeatherReport } from "../services/weather/openMeteo";
import { getCachedWeather, putCachedWeather } from "../services/weather/cache";
import {
  browserOffsetSeconds,
  hoursSince,
  isLocalTime,
  summarizeWeather,
  utcMsToLocal,
  weatherWindow,
  zoneOffsetNow,
  zoneOffsetSeconds,
  type WeatherSummary,
} from "../services/weather/summary";

export type WeatherStatus = "idle" | "loading" | "done" | "error";

/**
 * Facts about the search itself, beside the map: when the subject went
 * missing (local time at the last known point) and the weather at the last
 * known point since then.
 */
interface SearchStatsState {
  /** Local time at the LKP the subject was last seen, "YYYY-MM-DDTHH:mm". */
  missingSince: string | null;
  /** The LKP's IANA time zone, from the last weather fetch; saved with the search. */
  timeZone: string | null;
  weatherStatus: WeatherStatus;
  weather: WeatherReport | null;
  summary: WeatherSummary | null;
  weatherError: string | null;
  /** Point, time last seen and hour the current weather was fetched for. */
  weatherKey: string | null;

  /** Sets the time last seen (null clears it) and the simulation's hours missing. */
  setMissingSince: (missingSince: string | null) => void;
  /** Restores a saved search, without marking it changed. */
  hydrate: (missingSince: string | null, timeZone: string | null) => void;
  /** Fetches weather for the current LKP and time last seen, unless it is current. */
  refreshWeather: (force?: boolean) => Promise<void>;
}

function currentIpp(): { lat: number; lng: number } | null {
  const p = useAppStore.getState().markers.byId.ipp?.lngLat;
  return p ? { lat: p.lat, lng: p.lng } : null;
}

/**
 * The UTC offset at the LKP when the subject was last seen: from its time
 * zone once weather has been fetched, otherwise this browser's.
 */
export function locationOffsetSeconds(state = useSearchStatsStore.getState()): number {
  if (!state.missingSince) return 0;
  const zone = state.timeZone ? zoneOffsetSeconds(state.missingSince, state.timeZone) : null;
  return zone ?? state.weather?.utcOffsetSeconds ?? browserOffsetSeconds(state.missingSince);
}

/** Hours since the subject was last seen, or null if no time is set. */
export function hoursMissing(state = useSearchStatsStore.getState(), nowMs = Date.now()): number | null {
  if (!state.missingSince) return null;
  return hoursSince(state.missingSince, locationOffsetSeconds(state), nowMs);
}

/** Current local time at the LKP, "YYYY-MM-DDTHH:mm". */
export function localNow(state = useSearchStatsStore.getState(), nowMs = Date.now()): string {
  const offset =
    (state.timeZone ? zoneOffsetNow(state.timeZone, nowMs) : null) ??
    -new Date(nowMs).getTimezoneOffset() * 60;
  return utcMsToLocal(nowMs, offset);
}

/** Feeds the time missing to the simulation, which limits how far subjects walk. */
function syncSimulationHours() {
  const hours = hoursMissing();
  const sim = useSimulationStore.getState();
  if (hours === null || hours < 0 || sim.status === "running") return;
  sim.setHoursElapsed(Math.round(hours * 2) / 2);
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

let inflight: { key: string; promise: Promise<void>; controller: AbortController } | null = null;

export const useSearchStatsStore = create<SearchStatsState>((set, get) => ({
  missingSince: null,
  timeZone: null,
  weatherStatus: "idle",
  weather: null,
  summary: null,
  weatherError: null,
  weatherKey: null,

  setMissingSince: (missingSince) => {
    if (missingSince !== null && !isLocalTime(missingSince)) return;
    set({ missingSince });
    syncSimulationHours();
    void get().refreshWeather();
  },

  hydrate: (missingSince, timeZone) => {
    set({
      missingSince: missingSince && isLocalTime(missingSince) ? missingSince : null,
      timeZone,
      weatherStatus: "idle",
      weather: null,
      summary: null,
      weatherError: null,
      weatherKey: null,
    });
    syncSimulationHours();
  },

  refreshWeather: (force = false) => {
    const { missingSince } = get();
    const ipp = currentIpp();
    if (!missingSince || !ipp) {
      inflight?.controller.abort();
      inflight = null;
      set({ weatherStatus: "idle", summary: null, weatherError: null, weatherKey: null });
      return Promise.resolve();
    }
    const nowMs = Date.now();
    const offset = locationOffsetSeconds();
    if (hoursSince(missingSince, offset, nowMs) < 0) {
      set({
        weatherStatus: "error",
        summary: null,
        weatherKey: null,
        weatherError: "The time last seen is in the future.",
      });
      return Promise.resolve();
    }
    const hour = utcMsToLocal(nowMs, 0).slice(0, 13);
    const key = `${ipp.lat.toFixed(3)},${ipp.lng.toFixed(3)}|${missingSince}|${hour}`;
    if (!force && inflight?.key === key) return inflight.promise;
    if (!force && get().weatherKey === key && get().weatherStatus === "done") return Promise.resolve();

    inflight?.controller.abort();
    const controller = new AbortController();
    // The location's offset may differ from the guess, so fetch a day either side.
    const guess = weatherWindow(missingSince, offset, nowMs);
    set({ weatherStatus: "loading", weatherError: null });
    const request = {
      ...ipp,
      startDate: addDays(guess.startDate, -1),
      endDate: addDays(guess.endDate, 1),
    };
    const cached = force ? null : getCachedWeather(request, nowMs);
    const promise = (
      cached
        ? Promise.resolve(cached)
        : fetchWeather(ipp, request.startDate, request.endDate, guess.today, controller.signal).then(
            (report) => {
              putCachedWeather(request, report, nowMs);
              return report;
            },
          )
    )
      .then((report) => {
        if (inflight?.controller !== controller) return;
        const win = weatherWindow(missingSince, report.utcOffsetSeconds, nowMs);
        set({
          weatherStatus: "done",
          weather: report,
          timeZone: report.timezone,
          summary: summarizeWeather(report, win.startLocal, win.endLocal, win.truncated),
          weatherKey: key,
        });
        // Hours missing, now in the LKP's own time zone.
        syncSimulationHours();
      })
      .catch((error: Error) => {
        if (inflight?.controller !== controller || error.name === "AbortError") return;
        set({ weatherStatus: "error", summary: null, weatherKey: null, weatherError: error.message });
      })
      .finally(() => {
        if (inflight?.controller === controller) inflight = null;
      });
    inflight = { key, promise, controller };
    return promise;
  },
}));

// Weather follows the last known point.
let ippTimer: ReturnType<typeof setTimeout> | null = null;
useAppStore.subscribe((state, prev) => {
  if (state.markers.byId.ipp?.lngLat === prev.markers.byId.ipp?.lngLat) return;
  if (!useSearchStatsStore.getState().missingSince) return;
  if (ippTimer) clearTimeout(ippTimer);
  ippTimer = setTimeout(() => void useSearchStatsStore.getState().refreshWeather(), 600);
});
