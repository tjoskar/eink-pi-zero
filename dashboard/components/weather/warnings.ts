/**
 * SMHI Weather warnings for the house: fetch, cache, and pick the one to show.
 *
 * Source: SMHI impact-based warnings, open data (https://opendata.smhi.se),
 * licensed CC BY 4.0. No API key.
 *
 *   https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json
 *
 * Each warning has one or more warning areas, each with a level, an
 * approximate start and (optionally) end, and a GeoJSON polygon. A warning
 * area applies when the house (WEATHER_LAT/WEATHER_LON) lies inside its
 * polygon, so sea areas never match.
 */

import { fetchJson, createCache } from "@tjoskar/eink";
import { config } from "../../config.ts";

type Position = number[]; // [lon, lat]
type Geometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

interface SmhiWarningArea {
  approximateStart?: string;
  approximateEnd?: string;
  warningLevel?: { code?: string };
  eventDescription?: { sv?: string };
  area?: { geometry?: Geometry };
}

type SmhiWarningsResponse = Array<{ warningAreas?: SmhiWarningArea[] }>;

/** The levels shown, lowest first. `MESSAGE` (e.g. water shortage) never shows. */
const LEVELS = ["YELLOW", "ORANGE", "RED"] as const;
type Level = (typeof LEVELS)[number];

const LEVEL_LABELS: Record<Level, string> = {
  YELLOW: "Gul varning",
  ORANGE: "Orange varning",
  RED: "Röd varning",
};

/** How far ahead an upcoming warning shows. */
const UPCOMING_MS = 24 * 3_600_000;

export interface WeatherWarning {
  /** "Orange varning" */
  level: string;
  /** SMHI's description, e.g. "Kuling 14-17 m/s". */
  description: string;
  /** "från sön 14:00" before it starts, "till 18:00" while active, null with no known end. */
  when: string | null;
  /** How many more warnings apply to the house. */
  more: number;
}

const cache = createCache<SmhiWarningsResponse>({
  file: "smhi_warnings_cache.json",
  ttlSeconds: 1800,
  label: "SMHI warnings",
});

function isResponse(data: unknown): data is SmhiWarningsResponse {
  return Array.isArray(data);
}

async function fetchResponse(): Promise<SmhiWarningsResponse | null> {
  const cached = cache.read();
  if (isResponse(cached)) return cached;

  const url = "https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json";
  const fresh = await fetchJson<SmhiWarningsResponse>(url, {
    timeout: config.apiTimeout,
    label: "SMHI warnings",
  });
  if (isResponse(fresh)) {
    cache.write(fresh);
    return fresh;
  }

  const stale = cache.read(true);
  if (isResponse(stale)) {
    console.log("Using stale SMHI warnings cache as fallback");
    return stale;
  }
  return null;
}

/** Even-odd ray casting over every ring, so holes count as outside. */
function inPolygon(rings: Position[][], lon: number, lat: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Malformed geometry counts as outside, so one bad area never hides the rest. */
function contains(geometry: Geometry | undefined, lon: number, lat: number): boolean {
  try {
    if (geometry?.type === "Polygon") return inPolygon(geometry.coordinates, lon, lat);
    if (geometry?.type === "MultiPolygon") {
      return geometry.coordinates.some((polygon) => inPolygon(polygon, lon, lat));
    }
  } catch {
    // e.g. a ring that is not an array
  }
  return false;
}

/** Highest level first, then the earliest start. */
const byPriority = (a: Applying, b: Applying) =>
  LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || a.start.getTime() - b.start.getTime();

interface Applying {
  level: Level;
  description: string;
  start: Date;
  end: Date | undefined;
}

/**
 * The warnings that apply to the house now or start within 24 h. A warning
 * can have nested areas (orange inside yellow); only its highest one counts,
 * so "+N" counts warnings, not areas.
 */
function applying(response: SmhiWarningsResponse, now: Date): Applying[] {
  const lat = Number(config.weatherLat);
  const lon = Number(config.weatherLon);
  const result: Applying[] = [];

  for (const warning of response) {
    let top: Applying | undefined;
    for (const area of warning?.warningAreas ?? []) {
      const level = LEVELS.find((l) => l === area?.warningLevel?.code);
      if (!level) continue;

      const start = new Date(area.approximateStart ?? "");
      if (Number.isNaN(start.getTime())) continue;
      if (start.getTime() - now.getTime() > UPCOMING_MS) continue;

      const end = area.approximateEnd ? new Date(area.approximateEnd) : undefined;
      // A passed end hides it, even from a stale cache.
      if (end && !(end > now)) continue;

      if (!contains(area.area?.geometry, lon, lat)) continue;

      const candidate = { level, description: area.eventDescription?.sv ?? "", start, end };
      if (!top || byPriority(candidate, top) < 0) top = candidate;
    }
    if (top) result.push(top);
  }
  return result;
}

const fmtTime = (d: Date) => d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });

/** "14:00" today, otherwise "sön 14:00". */
function fmtWhen(d: Date, now: Date): string {
  if (d.toDateString() === now.toDateString()) return fmtTime(d);
  return `${d.toLocaleDateString("sv-SE", { weekday: "short" })} ${fmtTime(d)}`;
}

/**
 * The Weather warning to show: the highest level, earliest start first, plus
 * how many more apply. null when none applies, or SMHI is down with nothing cached.
 */
export async function getWeatherWarning(now = new Date()): Promise<WeatherWarning | null> {
  const response = await fetchResponse();
  if (!response) return null;

  const warnings = applying(response, now).toSorted(byPriority);
  if (warnings.length === 0) return null;

  const [top] = warnings;
  const when =
    top.start > now
      ? `från ${fmtWhen(top.start, now)}`
      : top.end
        ? `till ${fmtWhen(top.end, now)}`
        : null;

  return {
    level: LEVEL_LABELS[top.level],
    description: top.description,
    when,
    more: warnings.length - 1,
  };
}
