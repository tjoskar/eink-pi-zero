/**
 * Fetch Example — OpenWeatherMap
 *
 * Fetches weather data from OpenWeatherMap 3.0 API and renders
 * current conditions + 5-day forecast to the e-ink display.
 *
 * Required env vars:
 *   WEATHER_API_KEY — your OpenWeatherMap API key
 *
 * Optional env vars:
 *   WEATHER_LAT, WEATHER_LON — coordinates (default: Stockholm)
 *   WEATHER_UNITS — metric | imperial | standard (default: metric)
 *   WEATHER_LANG — language code (default: en)
 *   CACHE_DURATION — cache TTL in seconds (default: 3600)
 *   API_TIMEOUT — request timeout in milliseconds (default: 10000)
 *
 * Run in dev/mock mode:
 *   WEATHER_API_KEY=xxx pnpm --filter fetch-example-openweather dev
 */

import { renderApp } from "./app.tsx";
import {
  renderToDisplay,
  registerFont,
  registerIconFont,
  initHardware,
  setTheme,
  EINK_BW_THEME,
  fontPath,
} from "@tjoskar/eink";

async function main(): Promise<void> {
  setTheme({ ...EINK_BW_THEME, defaultFont: "Noto Sans" });
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();

  console.log("Fetching weather data and rendering...");
  const canvas = await renderApp();

  console.log("Sending to display...");
  await using _hardware = await initHardware();
  await renderToDisplay(canvas);
  console.log("Done.");
}

await main();
