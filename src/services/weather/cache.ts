import { getDistance } from "geolib";
import type { WeatherReport } from "./openMeteo";

/**
 * Weather reports kept in this browser, so reopening a search, moving the
 * LKP a little or the hourly refresh don't call Open-Meteo again.
 *
 * A report serves a request when it was fetched near the point, covers the
 * requested dates, and is either recent or was fetched long enough after its
 * last date that its hours were already final.
 */

/** Model grids are 1–11 km; within this distance a report stands for the point. */
export const CACHE_RADIUS_KM = 2;
/** Reports that include recent or forecast hours are refreshed after this long. */
export const CACHE_MAX_AGE_MS = 60 * 60_000;
/** Fetched this long after its last date, a report's hours no longer change. */
const SETTLED_AFTER_MS = 6 * 86_400_000;
const MAX_ENTRIES = 12;
const STORAGE_KEY = "sarmapper:weather-cache";

export interface CacheEntry {
  lat: number;
  lng: number;
  startDate: string;
  endDate: string;
  fetchedAt: number;
  report: WeatherReport;
}

export interface CacheRequest {
  lat: number;
  lng: number;
  startDate: string;
  endDate: string;
}

/** Whether a cached report can answer a request at a given time. */
export function entryServes(entry: CacheEntry, req: CacheRequest, nowMs: number): boolean {
  if (entry.startDate > req.startDate || entry.endDate < req.endDate) return false;
  if (getDistance(entry, req) > CACHE_RADIUS_KM * 1000) return false;
  const fresh = nowMs - entry.fetchedAt <= CACHE_MAX_AGE_MS;
  // Past days the report was fetched well after: their hours are final.
  const settled = entry.fetchedAt - Date.parse(`${req.endDate}T00:00:00Z`) >= SETTLED_AFTER_MS;
  return fresh || settled;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readEntries(): CacheEntry[] {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as CacheEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeEntries(entries: CacheEntry[]) {
  const store = storage();
  if (!store) return;
  // Newest first; on a full storage quota, drop the oldest until it fits.
  for (let list = entries.slice(0, MAX_ENTRIES); list.length > 0; list = list.slice(0, -1)) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list));
      return;
    } catch {
      // Try again with fewer entries.
    }
  }
  store.removeItem(STORAGE_KEY);
}

/** A cached report for the request, preferring the most recently fetched. */
export function getCachedWeather(req: CacheRequest, nowMs = Date.now()): WeatherReport | null {
  const hit = readEntries()
    .filter((e) => entryServes(e, req, nowMs))
    .sort((a, b) => b.fetchedAt - a.fetchedAt)[0];
  return hit?.report ?? null;
}

export function putCachedWeather(req: CacheRequest, report: WeatherReport, nowMs = Date.now()) {
  const entry: CacheEntry = { ...req, fetchedAt: nowMs, report };
  // A new report replaces older ones it fully covers.
  const others = readEntries().filter(
    (e) =>
      !(
        e.startDate >= req.startDate &&
        e.endDate <= req.endDate &&
        getDistance(e, req) <= CACHE_RADIUS_KM * 1000
      ),
  );
  writeEntries([entry, ...others]);
}
