import type { WeatherHour, WeatherReport } from "./openMeteo";

/**
 * Times in a search are wall-clock times at the last known point,
 * "YYYY-MM-DDTHH:mm", the format of a datetime-local input and of
 * Open-Meteo's hourly times with timezone=auto. The location's UTC offset
 * turns them into instants.
 */
export const LOCAL_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Weather is fetched for at most this many days after the subject went missing. */
export const MAX_WINDOW_DAYS = 31;

const HOUR_MS = 3_600_000;

export function isLocalTime(value: string): boolean {
  return LOCAL_TIME_RE.test(value) && Number.isFinite(Date.parse(`${value}:00Z`));
}

export function localToUtcMs(local: string, utcOffsetSeconds: number): number {
  return Date.parse(`${local}:00Z`) - utcOffsetSeconds * 1000;
}

export function utcMsToLocal(ms: number, utcOffsetSeconds: number): string {
  return new Date(ms + utcOffsetSeconds * 1000).toISOString().slice(0, 16);
}

function offsetAtInstant(ms: number, timeZone: string): number | null {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(ms)
      .find((p) => p.type === "timeZoneName")?.value;
    if (!name) return null;
    if (name === "GMT") return 0;
    const m = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(name);
    if (!m) return null;
    return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3] ?? 0) * 60);
  } catch {
    return null;
  }
}

/** A time zone's UTC offset at a local time in it (daylight saving included), or null if unknown. */
export function zoneOffsetSeconds(local: string, timeZone: string): number | null {
  const asUtc = Date.parse(`${local}:00Z`);
  const first = offsetAtInstant(asUtc, timeZone);
  return first === null ? null : offsetAtInstant(asUtc - first * 1000, timeZone);
}

/** A time zone's UTC offset at an instant, or null if unknown. */
export function zoneOffsetNow(timeZone: string, nowMs: number): number | null {
  return offsetAtInstant(nowMs, timeZone);
}

/** This browser's UTC offset at a local time: the fallback before the location's is known. */
export function browserOffsetSeconds(local: string): number {
  const d = new Date(local);
  return Number.isFinite(d.getTime()) ? -d.getTimezoneOffset() * 60 : 0;
}

/** Hours from a local time to now; negative when it is in the future. */
export function hoursSince(local: string, utcOffsetSeconds: number, nowMs: number): number {
  return (nowMs - localToUtcMs(local, utcOffsetSeconds)) / HOUR_MS;
}

/** "1 d 4 h", "5 h 20 min", "40 min". */
export function formatDuration(hours: number): string {
  const totalMin = Math.max(0, Math.round(hours * 60));
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

/** The local dates and times to fetch weather for: from the hour last seen until now. */
export function weatherWindow(missingSince: string, utcOffsetSeconds: number, nowMs: number) {
  const startLocal = `${missingSince.slice(0, 13)}:00`;
  const nowLocal = utcMsToLocal(nowMs, utcOffsetSeconds);
  const capLocal = utcMsToLocal(
    localToUtcMs(startLocal, utcOffsetSeconds) + MAX_WINDOW_DAYS * 24 * HOUR_MS,
    utcOffsetSeconds,
  );
  const endLocal = nowLocal < capLocal ? nowLocal : capLocal;
  return {
    startLocal,
    endLocal,
    startDate: startLocal.slice(0, 10),
    endDate: endLocal.slice(0, 10),
    today: nowLocal.slice(0, 10),
    truncated: endLocal !== nowLocal,
  };
}

/** WMO weather interpretation codes, as Open-Meteo reports them. */
const WMO: Record<number, string> = {
  0: "Clear",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Heavy freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Showers",
  82: "Violent showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with heavy hail",
};

export function describeWeatherCode(code: number | null): string {
  if (code === null) return "Unknown";
  return WMO[code] ?? `Code ${code}`;
}

export interface DayWeather {
  date: string;
  minC: number | null;
  maxC: number | null;
  apparentMinC: number | null;
  precipitationMm: number;
  snowfallCm: number;
  maxGustKmh: number | null;
  /** The most severe WMO code of the day's hours in the window. */
  weatherCode: number | null;
  sunrise: string | null;
  sunset: string | null;
}

export interface WeatherSummary {
  /** First and last hour covered, local time. */
  from: string;
  to: string;
  hours: number;
  minC: number | null;
  maxC: number | null;
  apparentMinC: number | null;
  precipitationMm: number;
  snowfallCm: number;
  maxWindKmh: number | null;
  maxGustKmh: number | null;
  /** Hours with measurable precipitation (≥ 0.1 mm). */
  wetHours: number;
  /** Hours at or below 0 °C air temperature. */
  freezingHours: number;
  darkHours: number;
  /** The most recent hour in the window. */
  latest: WeatherHour | null;
  days: DayWeather[];
  /** The window stops before now (see MAX_WINDOW_DAYS). */
  truncated: boolean;
}

const nums = (values: (number | null)[]) => values.filter((v): v is number => v !== null);
const minOf = (values: (number | null)[]) => {
  const v = nums(values);
  return v.length ? Math.min(...v) : null;
};
const maxOf = (values: (number | null)[]) => {
  const v = nums(values);
  return v.length ? Math.max(...v) : null;
};
const sumOf = (values: (number | null)[]) => nums(values).reduce((a, b) => a + b, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Summarises the hours of a report between two local times (inclusive). */
export function summarizeWeather(
  report: WeatherReport,
  fromLocal: string,
  toLocal: string,
  truncated = false,
): WeatherSummary | null {
  // Archive data lags a few days behind and ends in empty hours: drop them.
  const hours = report.hours.filter(
    (h) => h.time >= fromLocal && h.time <= toLocal && h.temperatureC !== null,
  );
  if (hours.length === 0) return null;
  const sun = new Map(report.days.map((d) => [d.date, d]));
  const byDay = new Map<string, WeatherHour[]>();
  for (const h of hours) {
    const date = h.time.slice(0, 10);
    byDay.set(date, [...(byDay.get(date) ?? []), h]);
  }
  const days: DayWeather[] = [...byDay].map(([date, hs]) => ({
    date,
    minC: minOf(hs.map((h) => h.temperatureC)),
    maxC: maxOf(hs.map((h) => h.temperatureC)),
    apparentMinC: minOf(hs.map((h) => h.apparentC)),
    precipitationMm: round1(sumOf(hs.map((h) => h.precipitationMm))),
    snowfallCm: round1(sumOf(hs.map((h) => h.snowfallCm))),
    maxGustKmh: maxOf(hs.map((h) => h.gustKmh)),
    weatherCode: maxOf(hs.map((h) => h.weatherCode)),
    sunrise: sun.get(date)?.sunrise ?? null,
    sunset: sun.get(date)?.sunset ?? null,
  }));
  return {
    from: hours[0].time,
    to: hours[hours.length - 1].time,
    hours: hours.length,
    minC: minOf(hours.map((h) => h.temperatureC)),
    maxC: maxOf(hours.map((h) => h.temperatureC)),
    apparentMinC: minOf(hours.map((h) => h.apparentC)),
    precipitationMm: round1(sumOf(hours.map((h) => h.precipitationMm))),
    snowfallCm: round1(sumOf(hours.map((h) => h.snowfallCm))),
    maxWindKmh: maxOf(hours.map((h) => h.windKmh)),
    maxGustKmh: maxOf(hours.map((h) => h.gustKmh)),
    wetHours: hours.filter((h) => (h.precipitationMm ?? 0) >= 0.1).length,
    freezingHours: hours.filter((h) => h.temperatureC !== null && h.temperatureC <= 0).length,
    darkHours: hours.filter((h) => h.isDay === false).length,
    latest: hours[hours.length - 1],
    days,
    truncated,
  };
}

export const cToF = (c: number) => (c * 9) / 5 + 32;
