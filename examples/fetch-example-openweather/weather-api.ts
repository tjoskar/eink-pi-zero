/**
 * OpenWeatherMap 3.0 OneCall API — fetch, cache, and transform.
 *
 * Config via environment variables:
 *   WEATHER_API_KEY  — required
 *   WEATHER_LAT      — latitude  (default: 59.3293 — Stockholm)
 *   WEATHER_LON      — longitude (default: 18.0686)
 *   WEATHER_UNITS    — standard | metric | imperial (default: metric)
 *   WEATHER_LANG     — language code (default: en)
 *   CACHE_DURATION   — seconds (default: 3600)
 *   API_TIMEOUT      — milliseconds (default: 10000)
 */

import { getWeatherIconName } from "./weather-icons.ts";
import { fetchJson, createCache } from "@tjoskar/eink";

const config = {
  weatherApiKey: process.env.WEATHER_API_KEY,
  weatherLat: process.env.WEATHER_LAT ?? "59.3293",
  weatherLon: process.env.WEATHER_LON ?? "18.0686",
  weatherUnits: process.env.WEATHER_UNITS ?? "metric",
  weatherLang: process.env.WEATHER_LANG ?? "en",
  cacheDuration: Number(process.env.CACHE_DURATION ?? 3600),
  apiTimeout: Number(process.env.API_TIMEOUT ?? 10_000),
};

/** The parts of the OneCall response this example uses. */
interface WeatherCondition {
  icon: string; // OpenWeatherMap icon code, e.g. "01d"
}

interface OneCallResponse {
  current: {
    dt: number;
    temp: number;
    wind_speed: number;
    uvi: number;
    /** Not sent in polar areas during midnight sun and polar night. */
    sunrise?: number;
    sunset?: number;
    rain?: { "1h": number };
    weather: WeatherCondition[];
  };
  hourly: { dt: number; uvi: number; rain?: { "1h": number } }[];
  daily: { dt: number; temp: { min: number; max: number }; weather: WeatherCondition[] }[];
}

const DAYS_OF_WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface CurrentWeather {
  temp: string;
  icon: string; // Material Icon name
  windSpeed: string;
  sunTimes: string;
  rain: string;
  uvInfo: string;
}

export interface ForecastDay {
  day: string;
  icon: string; // Material Icon name
  temp: string;
}

export interface WeatherDisplayData {
  current: CurrentWeather;
  forecast: ForecastDay[];
}

const cache = createCache<OneCallResponse>({
  file: "weather_cache.json",
  ttlSeconds: config.cacheDuration,
  label: "Weather",
});

async function fetchFromApi(): Promise<OneCallResponse | null> {
  if (!config.weatherApiKey) {
    throw new Error("WEATHER_API_KEY is not set: get a key from openweathermap.org and set it");
  }
  const url =
    `https://api.openweathermap.org/data/3.0/onecall` +
    `?lat=${config.weatherLat}&lon=${config.weatherLon}&units=${config.weatherUnits}&lang=${config.weatherLang}&appid=${config.weatherApiKey}`;

  return fetchJson<OneCallResponse>(url, {
    timeout: config.apiTimeout,
    label: "Weather",
  });
}

async function fetchWeatherData(): Promise<OneCallResponse | null> {
  const cached = cache.read();
  if (cached) return cached;

  const data = await fetchFromApi();
  if (data) {
    cache.write(data);
    return data;
  }

  const stale = cache.read(true);
  if (stale) {
    console.log("Using stale weather cache as fallback");
    return stale;
  }
  return null;
}

function getRainTotal({ current, hourly }: OneCallResponse): number {
  const now = new Date(current.dt * 1000);
  const today = now.toDateString();

  if (hourly.length === 0) {
    return current.rain?.["1h"] ?? 0;
  }

  let total = 0;
  for (const hour of hourly) {
    const hourDate = new Date(hour.dt * 1000);
    if (hourDate.toDateString() !== today) continue;
    if (hourDate < now) continue;
    total += hour.rain?.["1h"] ?? 0;
  }
  return total;
}

function getUvInfo({ current, hourly }: OneCallResponse): string {
  const currentUv = current.uvi;
  const today = new Date(current.dt * 1000).toDateString();

  let maxUv = currentUv;
  const highUvHours: number[] = [];

  for (const hour of hourly) {
    const hourDate = new Date(hour.dt * 1000);
    if (hourDate.toDateString() !== today) continue;

    const uv = hour.uvi;
    if (uv > maxUv) maxUv = uv;
    if (uv >= 3) highUvHours.push(hourDate.getHours());
  }

  if (highUvHours.length === 0) {
    return `${Math.round(currentUv)}`;
  }

  const minH = Math.min(...highUvHours);
  const maxH = Math.max(...highUvHours);
  return `${Math.round(currentUv)} (${Math.round(maxUv)}, ${minH} - ${maxH})`;
}

/** A Unix time as "HH:MM", or "–" when the API did not send it. */
function fmtTime(unixSeconds: number | undefined): string {
  if (unixSeconds === undefined) return "–";
  return new Date(unixSeconds * 1000).toLocaleTimeString("sv-SE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export async function getWeatherDisplayData(): Promise<WeatherDisplayData | null> {
  const data = await fetchWeatherData();
  if (!data) return null;

  const { current, daily } = data;

  const forecast: ForecastDay[] = daily.slice(1, 6).map((day) => ({
    day: DAYS_OF_WEEK[new Date(day.dt * 1000).getDay()],
    icon: getWeatherIconName(day.weather[0].icon),
    temp: `${Math.round(day.temp.min)}°/${Math.round(day.temp.max)}°`,
  }));

  return {
    current: {
      temp: `${Math.round(current.temp)}°`,
      icon: getWeatherIconName(current.weather[0].icon),
      windSpeed: `${Math.round(current.wind_speed)} m/s`,
      sunTimes: `${fmtTime(current.sunrise)} / ${fmtTime(current.sunset)}`,
      rain: `${getRainTotal(data).toFixed(1)} mm`,
      uvInfo: getUvInfo(data),
    },
    forecast,
  };
}
