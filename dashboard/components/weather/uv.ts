/**
 * Hourly UV index from Open-Meteo, with its own cache.
 *
 * Source: Open-Meteo (https://open-meteo.com), data licensed CC BY 4.0.
 * Free for non-commercial use without an API key (fewer than 10 000 calls a
 * day); the Dashboard makes at most a few dozen.
 *
 * `uv_index` is the mean over the hour that ends at each timestamp.
 */

import { createCache } from "@tjoskar/eink";
import { cachedJson } from "../../cached-json.ts";
import { config } from "../../config.ts";

interface OpenMeteoResponse {
  hourly: { time: number[]; uv_index: Array<number | null> };
}

export interface UvHour {
  /** Start of the hour the value covers. */
  start: Date;
  uv: number;
}

const cache = createCache<OpenMeteoResponse>({
  file: "uv_cache.json",
  ttlSeconds: 3 * 3600,
  label: "UV",
});

function isResponse(data: unknown): data is OpenMeteoResponse {
  const hourly = (data as OpenMeteoResponse | null)?.hourly;
  return Array.isArray(hourly?.time) && Array.isArray(hourly?.uv_index);
}

function fetchResponse(): Promise<OpenMeteoResponse | null> {
  // Unix time avoids Open-Meteo's fixed-offset local times; `timezone=auto`
  // still makes the two days local days.
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${config.weatherLat}&longitude=${config.weatherLon}` +
    `&hourly=uv_index&timezone=auto&timeformat=unixtime&forecast_days=2`;
  return cachedJson({ cache, label: "UV", url, isValid: isResponse });
}

/** Hourly UV values, or an empty list when Open-Meteo fails and nothing is cached. */
export async function getUvHours(): Promise<UvHour[]> {
  const response = await fetchResponse();
  if (!response) return [];
  const { time, uv_index } = response.hourly;
  const hours: UvHour[] = [];
  time.forEach((end, i) => {
    const uv = uv_index[i];
    if (typeof end !== "number" || typeof uv !== "number" || !Number.isFinite(uv)) return;
    hours.push({ start: new Date((end - 3600) * 1000), uv });
  });
  return hours;
}
