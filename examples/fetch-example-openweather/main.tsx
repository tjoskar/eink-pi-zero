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
import { initHardware } from "@tjoskar/eink";
import { App } from "./app.tsx";

await using hardware = await initHardware({ mode: "mono" });

// <App> is an async component: it fetches the weather while the frame is built.
console.log("Fetching weather data and rendering...");
await hardware.show(<App />);
console.log("Done.");
