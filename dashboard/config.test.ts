import { expect, test } from "vitest";
import { type Config, missingConfig } from "./config.ts";

const complete: Config = {
  mqttHost: "broker.local",
  mqttPort: 1883,
  mqttUsername: "",
  mqttPassword: "",
  tibberToken: "",
  weatherLat: "59.3293",
  weatherLon: "18.0686",
  apiTimeout: 5000,
  renderOnce: false,
};

test("nothing missing when the required variables are set; the rest are optional", () => {
  expect(missingConfig(complete)).toEqual([]);
});

test("lists every missing required variable", () => {
  expect(missingConfig({ ...complete, mqttHost: "", weatherLat: "", weatherLon: "" })).toEqual([
    "MQTT_HOST",
    "WEATHER_LAT",
    "WEATHER_LON",
  ]);
});

test("RENDER_ONCE needs no broker", () => {
  expect(missingConfig({ ...complete, mqttHost: "", renderOnce: true })).toEqual([]);
});
