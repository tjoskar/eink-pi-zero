const _config = {
  mqttHost: process.env.MQTT_HOST ?? "",
  mqttPort: Number(process.env.MQTT_PORT ?? 1883),
  mqttUsername: process.env.MQTT_USERNAME ?? "",
  mqttPassword: process.env.MQTT_PASSWORD ?? "",
  tibberToken: process.env.TIBBER_TOKEN ?? "",
  weatherLat: process.env.WEATHER_LAT ?? "",
  weatherLon: process.env.WEATHER_LON ?? "",
  cacheDuration: Number(process.env.CACHE_DURATION ?? 3600),
  /**
   * Per request to SMHI, Open-Meteo and Tibber, in ms. A cold HTTPS request
   * from the Pi Zero takes 0.5–1.1 s even when idle, and at start it shares
   * the CPU with the first render. Sources fetch in parallel, so a render waits
   * at most this long for data.
   */
  apiTimeout: Number(process.env.API_TIMEOUT || 5_000),
  renderOnce: process.env.RENDER_ONCE === "1",
};

export type Config = typeof _config;

/**
 * Set config overrides (typically in tests).
 */
export function overrideConfig(partial: Partial<Config>): void {
  Object.assign(_config, partial);
}

export const config: Config = new Proxy(_config, {
  get(target, prop) {
    if (prop in target) {
      return target[prop as keyof Config];
    }
    throw new Error(`Config property "${String(prop)}" does not exist. Add it to the .env file`);
  },
});
