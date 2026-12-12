import { useEffect, useState } from "react";
import { ChevronDown, Clock, RefreshCw, X } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { useUiStore } from "../store/uiStore";
import { hoursMissing, localNow, useSearchStatsStore } from "../store/searchStatsStore";
import {
  cToF,
  describeWeatherCode,
  formatDuration,
  type WeatherSummary,
} from "../services/weather/summary";

const cardClass = "map-surface";
const fieldLabelClass = "text-[12px] font-medium text-slate-warm";
const fieldClass =
  "mt-1 w-full rounded-md border border-rule-strong bg-white px-2 py-1.5 text-[13px] text-ink outline-none focus:border-charcoal";

/** Re-renders every minute, so elapsed time stays current. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
}

/** A local "YYYY-MM-DDTHH:mm" time as written, without converting time zones. */
function formatLocal(local: string, withDate = true): string {
  return new Date(`${local}:00Z`).toLocaleString(undefined, {
    timeZone: "UTC",
    ...(withDate ? { weekday: "short", day: "numeric", month: "short" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
  });
}

const temp = (c: number | null) => (c === null ? "–" : `${Math.round(c)} °C`);
const tempBoth = (c: number | null) =>
  c === null ? "–" : `${Math.round(c)} °C (${Math.round(cToF(c))} °F)`;

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-warm-gray">{label}</div>
      <div className="text-[13px] text-ink tabular-nums leading-snug">{value}</div>
      {detail && <div className="text-[11px] text-slate-warm tabular-nums leading-snug">{detail}</div>}
    </div>
  );
}

const sourceLink = (
  <a
    href="https://open-meteo.com/"
    target="_blank"
    rel="noreferrer"
    className="text-warm-gray underline hover:text-ink"
  >
    Open-Meteo
  </a>
);

/** The headline figures, with the rest behind "More". */
function WeatherDetails({ summary, elevationM }: { summary: WeatherSummary; elevationM: number | null }) {
  const [expanded, setExpanded] = useState(false);
  const latest = summary.latest;
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-3 gap-x-3">
        <Stat
          label="Now"
          value={latest ? temp(latest.temperatureC) : "–"}
          detail={latest ? describeWeatherCode(latest.weatherCode) : undefined}
        />
        <Stat
          label="Low / high"
          value={`${summary.minC === null ? "–" : Math.round(summary.minC)} / ${temp(summary.maxC)}`}
        />
        <Stat
          label={summary.snowfallCm > 0 ? "Snow" : "Precip"}
          value={
            summary.snowfallCm > 0
              ? `${summary.snowfallCm.toFixed(1)} cm`
              : `${summary.precipitationMm.toFixed(1)} mm`
          }
        />
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <button
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex items-center gap-0.5 font-medium text-slate-warm hover:text-ink cursor-pointer"
        >
          <ChevronDown
            size={13}
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
          />
          {expanded ? "Less" : "More weather"}
        </button>
        {!expanded && <span className="text-warm-gray">Data: {sourceLink}</span>}
      </div>

      {expanded && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <Stat label="Coldest feels-like" value={tempBoth(summary.apparentMinC)} />
            <Stat
              label="Precipitation"
              value={`${summary.precipitationMm.toFixed(1)} mm`}
              detail={
                summary.snowfallCm > 0
                  ? `incl. ${summary.snowfallCm.toFixed(1)} cm snow · ${summary.wetHours} wet h`
                  : `${summary.wetHours} wet h`
              }
            />
            <Stat
              label="Wind"
              value={summary.maxWindKmh === null ? "–" : `max ${Math.round(summary.maxWindKmh)} km/h`}
              detail={summary.maxGustKmh === null ? undefined : `gusts ${Math.round(summary.maxGustKmh)} km/h`}
            />
            <Stat
              label="Exposure"
              value={`${summary.darkHours} of ${summary.hours} h dark`}
              detail={`${summary.freezingHours} h at or below 0 °C`}
            />
          </div>

          {summary.days.length > 1 && (
            <table className="w-full text-[12px] text-charcoal tabular-nums">
              <thead>
                <tr className="text-warm-gray">
                  <th className="text-left font-normal">Day</th>
                  <th className="text-right font-normal">Low/high</th>
                  <th className="text-right font-normal">Precip</th>
                  <th className="text-right font-normal">Gust</th>
                </tr>
              </thead>
              <tbody>
                {summary.days.map((d) => (
                  <tr key={d.date} title={describeWeatherCode(d.weatherCode)}>
                    <td>{formatDay(d.date)}</td>
                    <td className="text-right">
                      {d.minC === null ? "–" : Math.round(d.minC)}/{d.maxC === null ? "–" : Math.round(d.maxC)}°
                    </td>
                    <td className="text-right">
                      {d.snowfallCm > 0 ? `${d.snowfallCm.toFixed(0)} cm` : `${d.precipitationMm.toFixed(1)} mm`}
                    </td>
                    <td className="text-right">{d.maxGustKmh === null ? "–" : Math.round(d.maxGustKmh)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {summary.truncated && (
            <p className="m-0 text-[11px] text-slate-warm leading-snug">
              Showing the first {summary.days.length} days after the subject was last seen.
            </p>
          )}
          <p className="m-0 pt-2 border-t border-rule text-[11px] text-warm-gray leading-relaxed">
            Modelled hourly weather at the LKP
            {elevationM !== null ? ` (grid elevation ${Math.round(elevationM)} m)` : ""}, from{" "}
            {formatLocal(summary.from)} to {formatLocal(summary.to)}. Weather data by {sourceLink}{" "}
            (CC BY 4.0).
          </p>
        </div>
      )}
    </div>
  );
}

/** When the subject went missing, and the weather at the LKP since then. */
export default function SearchStatsPanel() {
  useMinuteTick();
  const open = useUiStore((u) => u.statsPanelOpen);
  const setOpen = useUiStore((u) => u.setStatsPanelOpen);
  const stats = useSearchStatsStore();
  const hasIpp = useAppStore((s) => Boolean(s.markers.byId.ipp));
  const hours = hoursMissing(stats);

  // Weather is fetched when it's shown or asked for, and refreshed hourly.
  useEffect(() => {
    if (open) void useSearchStatsStore.getState().refreshWeather();
  }, [open, stats.missingSince, hasIpp]);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Open search stats"
        title="Time missing and weather"
        className={`flex shrink-0 items-center justify-center gap-1.5 h-8 min-w-8 px-2 ${cardClass} text-charcoal hover:text-ink cursor-pointer transition-colors`}
      >
        <Clock size={16} strokeWidth={1.75} className={hours !== null ? "text-orange-brand" : ""} />
        {hours !== null && hours >= 0 && (
          <span className="text-[12px] font-medium tabular-nums">{formatDuration(hours)}</span>
        )}
      </button>
    );
  }

  const tz = stats.weather?.timezoneAbbreviation;

  return (
    <div className={`${cardClass} w-[288px] max-h-full min-h-0 overflow-y-auto`}>
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <div className="text-[13px] font-semibold text-ink">Search stats</div>
        <button
          onClick={() => setOpen(false)}
          aria-label="Close search stats"
          className="-mr-1 p-1 rounded-md text-warm-gray hover:bg-silver-light hover:text-charcoal cursor-pointer transition-colors"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-3.5 pb-3.5 space-y-3">
        <label className="block">
          <span className={fieldLabelClass}>Last seen (local time at the LKP)</span>
          <div className="flex gap-2">
            <input
              type="datetime-local"
              value={stats.missingSince ?? ""}
              max={localNow(stats)}
              onChange={(e) => stats.setMissingSince(e.target.value || null)}
              className={fieldClass}
            />
            {stats.missingSince && (
              <button
                onClick={() => stats.setMissingSince(null)}
                aria-label="Clear time last seen"
                className="mt-1 px-2 rounded-md border border-rule-strong text-slate-warm hover:text-ink hover:bg-snow cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </label>

        {stats.missingSince && hours !== null && (
          <div>
            {hours >= 0 ? (
              <>
                <div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">
                  {formatDuration(hours)}
                  <span className="ml-1.5 text-[13px] font-normal text-slate-warm">missing</span>
                </div>
                <div className="text-[12px] text-slate-warm">
                  Since {formatLocal(stats.missingSince)}
                  {tz ? ` ${tz}` : ""}
                </div>
              </>
            ) : (
              <div className="text-[12px] text-orange-brand">The time last seen is in the future.</div>
            )}
          </div>
        )}

        {stats.missingSince && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className={fieldLabelClass}>Weather at the LKP since then</span>
              {hasIpp && stats.weatherStatus !== "loading" && (
                <button
                  onClick={() => void stats.refreshWeather(true)}
                  aria-label="Refresh weather"
                  className="p-1 -mr-1 rounded-md text-warm-gray hover:text-ink hover:bg-silver-light cursor-pointer"
                >
                  <RefreshCw size={12} />
                </button>
              )}
            </div>
            {!hasIpp ? (
              <div className="text-[12px] text-slate-warm">Place the last known point to see weather.</div>
            ) : stats.weatherStatus === "loading" ? (
              <div className="text-[12px] text-slate-warm">Loading weather…</div>
            ) : stats.weatherStatus === "error" ? (
              <div className="text-[12px] text-orange-brand leading-snug">{stats.weatherError}</div>
            ) : stats.summary ? (
              <WeatherDetails summary={stats.summary} elevationM={stats.weather?.elevationM ?? null} />
            ) : stats.weatherStatus === "done" ? (
              <div className="text-[12px] text-slate-warm">No weather data for this period yet.</div>
            ) : null}
          </div>
        )}

        {!stats.missingSince && (
          <p className="m-0 text-[12px] text-slate-warm leading-snug">
            Set it to track time missing and the weather at the LKP.
          </p>
        )}
      </div>
    </div>
  );
}
