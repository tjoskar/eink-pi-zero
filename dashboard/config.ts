/**
 * The Dashboard's settings, from environment variables (see `.env.example`).
 * An empty variable counts as unset. `main.tsx` checks `missingConfig()` at
 * start, so the rest of the code can rely on the required ones.
 */
const env = process.env;

export const config = {
  mqttHost: env.MQTT_HOST || "",
  mqttPort: Number(env.MQTT_PORT || 1883),
  mqttUsername: env.MQTT_USERNAME || "",
  mqttPassword: env.MQTT_PASSWORD || "",
  /** Optional: without it the electricity section shows "Elprisdata saknas". */
  tibberToken: env.TIBBER_TOKEN || "",
  weatherLat: env.WEATHER_LAT || "",
  weatherLon: env.WEATHER_LON || "",
  /**
   * Per request to SMHI, Open-Meteo and Tibber, in ms. A cold HTTPS request
   * from the Pi Zero takes 0.5–1.1 s even when idle, and at start it shares
   * the CPU with the first render. Sources fetch in parallel, so a render waits
   * at most this long for data.
   */
  apiTimeout: Number(env.API_TIMEOUT || 5_000),
  renderOnce: env.RENDER_ONCE === "1",
};

export type Config = typeof config;

/**
 * Set config overrides (typically in tests).
 */
export function overrideConfig(partial: Partial<Config>): void {
  Object.assign(config, partial);
}

/**
 * The required variables that are not set. `MQTT_HOST` is not needed for
 * `RENDER_ONCE=1`, which never connects to the broker.
 */
export function missingConfig(c: Config = config): string[] {
  const missing: string[] = [];
  if (!c.mqttHost && !c.renderOnce) missing.push("MQTT_HOST");
  if (!c.weatherLat) missing.push("WEATHER_LAT");
  if (!c.weatherLon) missing.push("WEATHER_LON");
  return missing;
}
