/**
 * Historical weather at the last known point from Open-Meteo
 * (https://open-meteo.com), free for non-commercial use without a key.
 *
 * Requests go from the browser: Open-Meteo's free tier is limited per IP, and
 * shared server IPs exhaust it. Times are wall-clock times at the location
 * (timezone=auto), the same frame the planner gives the time last seen in.
 */

export interface WeatherHour {
  /** Local time at the location, "YYYY-MM-DDTHH:mm". */
  time: string;
  temperatureC: number | null;
  apparentC: number | null;
  precipitationMm: number | null;
  snowfallCm: number | null;
  windKmh: number | null;
  gustKmh: number | null;
  humidityPct: number | null;
  weatherCode: number | null;
  isDay: boolean | null;
}

export interface WeatherReport {
  source: "forecast" | "archive";
  latitude: number;
  longitude: number;
  elevationM: number | null;
  timezone: string;
  timezoneAbbreviation: string;
  utcOffsetSeconds: number;
  hours: WeatherHour[];
  /** Sunrise and sunset per local day, "YYYY-MM-DDTHH:mm". */
  days: { date: string; sunrise: string | null; sunset: string | null }[];
}

const HOURLY = [
  "temperature_2m",
  "apparent_temperature",
  "precipitation",
  "snowfall",
  "wind_speed_10m",
  "wind_gusts_10m",
  "relative_humidity_2m",
  "weather_code",
  "is_day",
] as const;

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";

/**
 * The forecast API serves the recent past (up to 92 days back) from the
 * high-resolution models, without the reanalysis archive's ~5 day delay.
 * Older ranges come from the archive.
 */
export const FORECAST_PAST_DAYS = 85;

const DAY_MS = 86_400_000;

/** Which API serves a range of local dates, given today's date. */
export function sourceFor(startDate: string, today: string): WeatherReport["source"] {
  const ageDays = (Date.parse(today) - Date.parse(startDate)) / DAY_MS;
  return ageDays <= FORECAST_PAST_DAYS ? "forecast" : "archive";
}

export function buildWeatherUrl(
  point: { lat: number; lng: number },
  startDate: string,
  endDate: string,
  source: WeatherReport["source"],
): string {
  const params = new URLSearchParams({
    latitude: point.lat.toFixed(4),
    longitude: point.lng.toFixed(4),
    start_date: startDate,
    end_date: endDate,
    hourly: HOURLY.join(","),
    daily: "sunrise,sunset",
    timezone: "auto",
    wind_speed_unit: "kmh",
  });
  return `${source === "forecast" ? FORECAST_URL : ARCHIVE_URL}?${params}`;
}

type Series = (number | null)[] | undefined;
const at = (series: Series, i: number) => {
  const v = series?.[i];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** Parses an Open-Meteo response; throws on an error body. */
export function parseWeather(body: any, source: WeatherReport["source"]): WeatherReport {
  if (!body || body.error) throw new Error(body?.reason ?? "Weather is unavailable.");
  const h = body.hourly ?? {};
  const times: string[] = h.time ?? [];
  const hours: WeatherHour[] = times.map((time, i) => {
    const isDay = at(h.is_day, i);
    return {
      time,
      temperatureC: at(h.temperature_2m, i),
      apparentC: at(h.apparent_temperature, i),
      precipitationMm: at(h.precipitation, i),
      snowfallCm: at(h.snowfall, i),
      windKmh: at(h.wind_speed_10m, i),
      gustKmh: at(h.wind_gusts_10m, i),
      humidityPct: at(h.relative_humidity_2m, i),
      weatherCode: at(h.weather_code, i),
      isDay: isDay === null ? null : isDay > 0,
    };
  });
  const d = body.daily ?? {};
  const days = ((d.time ?? []) as string[]).map((date, i) => ({
    date,
    sunrise: d.sunrise?.[i] ?? null,
    sunset: d.sunset?.[i] ?? null,
  }));
  return {
    source,
    latitude: body.latitude,
    longitude: body.longitude,
    elevationM: typeof body.elevation === "number" ? body.elevation : null,
    timezone: body.timezone ?? "GMT",
    timezoneAbbreviation: body.timezone_abbreviation ?? "",
    utcOffsetSeconds: body.utc_offset_seconds ?? 0,
    hours,
    days,
  };
}

/** Fetches hourly weather for a range of local dates at a point. */
export async function fetchWeather(
  point: { lat: number; lng: number },
  startDate: string,
  endDate: string,
  today: string,
  signal?: AbortSignal,
): Promise<WeatherReport> {
  const source = sourceFor(startDate, today);
  let response: Response;
  try {
    response = await fetch(buildWeatherUrl(point, startDate, endDate, source), { signal });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new Error("Could not reach Open-Meteo for weather.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? "Open-Meteo's request limit for this network is used up. Try again later."
        : (body?.reason ?? `Weather is unavailable (HTTP ${response.status}).`),
    );
  }
  return parseWeather(body, source);
}
