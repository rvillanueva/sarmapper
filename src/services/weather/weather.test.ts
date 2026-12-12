import { describe, expect, it } from "vitest";
import { buildWeatherUrl, parseWeather, sourceFor } from "./openMeteo";
import {
  formatDuration,
  hoursSince,
  isLocalTime,
  localToUtcMs,
  summarizeWeather,
  utcMsToLocal,
  weatherWindow,
  zoneOffsetNow,
  zoneOffsetSeconds,
} from "./summary";

const PST = -8 * 3600;

describe("local times", () => {
  it("validates the datetime-local format", () => {
    expect(isLocalTime("2026-12-10T14:00")).toBe(true);
    expect(isLocalTime("2026-12-10 14:00")).toBe(false);
    expect(isLocalTime("2026-13-10T14:00")).toBe(false);
  });

  it("converts between local time at the LKP and instants", () => {
    const ms = localToUtcMs("2026-12-10T14:00", PST);
    expect(new Date(ms).toISOString()).toBe("2026-12-10T22:00:00.000Z");
    expect(utcMsToLocal(ms, PST)).toBe("2026-12-10T14:00");
  });

  it("counts hours missing in the LKP's time zone", () => {
    const now = Date.parse("2026-12-12T06:30:00Z"); // 22:30 on the 11th in PST
    expect(hoursSince("2026-12-10T14:00", PST, now)).toBeCloseTo(32.5);
    expect(hoursSince("2026-12-11T23:00", PST, now)).toBeLessThan(0);
  });

  it("reads a time zone's offset, daylight saving included", () => {
    expect(zoneOffsetSeconds("2026-12-10T14:00", "America/Los_Angeles")).toBe(PST);
    expect(zoneOffsetSeconds("2026-07-04T14:00", "America/Los_Angeles")).toBe(-7 * 3600);
    expect(zoneOffsetSeconds("2026-07-04T14:00", "Asia/Kolkata")).toBe(5.5 * 3600);
    expect(zoneOffsetSeconds("2026-07-04T14:00", "GMT")).toBe(0);
    expect(zoneOffsetNow("America/Denver", Date.parse("2026-12-12T06:30:00Z"))).toBe(-7 * 3600);
    expect(zoneOffsetSeconds("2026-07-04T14:00", "Not/A_Zone")).toBeNull();
  });

  it("formats durations", () => {
    expect(formatDuration(0.5)).toBe("30 min");
    expect(formatDuration(5.25)).toBe("5 h 15 min");
    expect(formatDuration(28)).toBe("1 d 4 h");
    expect(formatDuration(48)).toBe("2 d");
  });

  it("fetches from the hour last seen until now, capped at 31 days", () => {
    const now = Date.parse("2026-12-12T06:30:00Z");
    expect(weatherWindow("2026-12-10T14:40", PST, now)).toEqual({
      startLocal: "2026-12-10T14:00",
      endLocal: "2026-12-11T22:30",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      today: "2026-12-11",
      truncated: false,
    });
    const long = weatherWindow("2026-09-01T08:00", PST, now);
    expect(long.endLocal).toBe("2026-10-02T08:00");
    expect(long.truncated).toBe(true);
  });
});

describe("Open-Meteo requests", () => {
  it("uses the forecast API for the recent past and the archive before that", () => {
    expect(sourceFor("2026-12-01", "2026-12-12")).toBe("forecast");
    expect(sourceFor("2026-06-01", "2026-12-12")).toBe("archive");
  });

  it("asks for local times at the point", () => {
    const url = new URL(buildWeatherUrl({ lat: 37.7, lng: -119.3 }, "2026-12-09", "2026-12-12", "forecast"));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("timezone")).toBe("auto");
    expect(url.searchParams.get("start_date")).toBe("2026-12-09");
    expect(url.searchParams.get("hourly")).toContain("apparent_temperature");
  });

  it("throws the API's reason on an error body", () => {
    expect(() => parseWeather({ error: true, reason: "Bad dates" }, "archive")).toThrow("Bad dates");
  });
});

/** An Open-Meteo body with one value per hour, starting at midnight local time. */
function body(hours: { temp: number | null; precip?: number; snow?: number; gust?: number; code?: number; day?: number }[]) {
  const time = hours.map((_, i) => {
    const d = new Date(Date.UTC(2026, 11, 10, i));
    return d.toISOString().slice(0, 16);
  });
  return {
    latitude: 37.7,
    longitude: -119.3,
    elevation: 2900,
    timezone: "America/Los_Angeles",
    timezone_abbreviation: "GMT-8",
    utc_offset_seconds: PST,
    hourly: {
      time,
      temperature_2m: hours.map((h) => h.temp),
      apparent_temperature: hours.map((h) => (h.temp === null ? null : h.temp - 5)),
      precipitation: hours.map((h) => h.precip ?? 0),
      snowfall: hours.map((h) => h.snow ?? 0),
      wind_speed_10m: hours.map(() => 10),
      wind_gusts_10m: hours.map((h) => h.gust ?? 20),
      relative_humidity_2m: hours.map(() => 80),
      weather_code: hours.map((h) => h.code ?? 0),
      is_day: hours.map((h) => h.day ?? 1),
    },
    daily: {
      time: ["2026-12-10", "2026-12-11"],
      sunrise: ["2026-12-10T07:05", "2026-12-11T07:06"],
      sunset: ["2026-12-10T16:45", "2026-12-11T16:45"],
    },
  };
}

describe("weather summary", () => {
  const hours = Array.from({ length: 30 }, (_, i) => ({
    temp: i - 10,
    precip: i === 12 ? 2.5 : i === 13 ? 0.04 : 0,
    snow: i === 12 ? 1.4 : 0,
    gust: i === 20 ? 65 : 20,
    code: i === 12 ? 73 : 2,
    day: i >= 7 && i < 17 ? 1 : 0,
  }));
  const report = parseWeather(body(hours), "forecast");

  it("summarises only the hours since last seen", () => {
    const s = summarizeWeather(report, "2026-12-10T05:00", "2026-12-11T05:00")!;
    expect(s.hours).toBe(25);
    expect(s.from).toBe("2026-12-10T05:00");
    expect(s.minC).toBe(-5);
    expect(s.maxC).toBe(19);
    expect(s.apparentMinC).toBe(-10);
    expect(s.precipitationMm).toBe(2.5);
    expect(s.snowfallCm).toBe(1.4);
    expect(s.wetHours).toBe(1);
    expect(s.freezingHours).toBe(6);
    expect(s.maxGustKmh).toBe(65);
    expect(s.darkHours).toBe(15);
    expect(s.latest?.time).toBe("2026-12-11T05:00");
  });

  it("breaks the period down by local day", () => {
    const s = summarizeWeather(report, "2026-12-10T05:00", "2026-12-11T05:00")!;
    expect(s.days.map((d) => d.date)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(s.days[0]).toMatchObject({ minC: -5, maxC: 13, weatherCode: 73, sunset: "2026-12-10T16:45" });
    expect(s.days[1]).toMatchObject({ minC: 14, maxC: 19, precipitationMm: 0 });
  });

  it("drops trailing hours the archive hasn't filled yet", () => {
    const partial = parseWeather(
      body([{ temp: 1 }, { temp: 2 }, { temp: null }, { temp: null }]),
      "archive",
    );
    const s = summarizeWeather(partial, "2026-12-10T00:00", "2026-12-10T03:00")!;
    expect(s.hours).toBe(2);
    expect(s.to).toBe("2026-12-10T01:00");
  });

  it("returns null when there is no data in the period", () => {
    expect(summarizeWeather(report, "2027-01-01T00:00", "2027-01-02T00:00")).toBeNull();
  });
});

describe("weather cache", async () => {
  const { entryServes, CACHE_MAX_AGE_MS } = await import("./cache");
  const report = parseWeather(body([{ temp: 1 }]), "forecast");
  const fetchedAt = Date.parse("2026-12-12T06:00:00Z");
  const entry = { lat: 37.7, lng: -119.3, startDate: "2026-12-09", endDate: "2026-12-13", fetchedAt, report };
  const req = { lat: 37.705, lng: -119.31, startDate: "2026-12-10", endDate: "2026-12-12" };

  it("serves nearby requests for dates it covers while fresh", () => {
    expect(entryServes(entry, req, fetchedAt + 10 * 60_000)).toBe(true);
  });

  it("refreshes reports with recent hours after an hour", () => {
    expect(entryServes(entry, req, fetchedAt + CACHE_MAX_AGE_MS + 1)).toBe(false);
  });

  it("keeps reports fetched long after their dates", () => {
    const old = { ...req, startDate: "2026-11-01", endDate: "2026-11-03" };
    const settled = { ...entry, startDate: "2026-10-31", endDate: "2026-11-04" };
    expect(entryServes(settled, old, fetchedAt + 30 * 86_400_000)).toBe(true);
  });

  it("misses points beyond the radius and dates outside the report", () => {
    expect(entryServes(entry, { ...req, lat: 37.75 }, fetchedAt)).toBe(false);
    expect(entryServes(entry, { ...req, startDate: "2026-12-08" }, fetchedAt)).toBe(false);
  });
});
