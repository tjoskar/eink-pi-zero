/**
 * MQTT Device Status — Main entry point.
 *
 * Connects to an MQTT broker and updates the e-ink display when device
 * states change. Subscribes to {MQTT_TOPIC_PREFIX}/# and expects payloads
 * of "on" or "off".
 *
 * Required env vars:
 *   MQTT_HOST — broker hostname
 *   MQTT_PORT — broker port (default: 1883)
 *   MQTT_USERNAME — broker username
 *   MQTT_PASSWORD — broker password
 *   MQTT_TOPIC_PREFIX — topic prefix to subscribe to (default: statechange)
 *
 * Run in mock mode:
 *   pnpm --filter mqtt-device-status dev   (reads the repo's .env)
 */

import mqtt from "mqtt";
import { initHardware } from "@tjoskar/eink";
import { once } from "node:events";
import { App } from "./app.tsx";
import { DEVICES_CONFIG } from "./devices.ts";

const MQTT_HOST = process.env.MQTT_HOST ?? "localhost";
const MQTT_PORT = parseInt(process.env.MQTT_PORT ?? "1883", 10);
const MQTT_USER = process.env.MQTT_USERNAME;
const MQTT_PASS = process.env.MQTT_PASSWORD;
const MQTT_TOPIC_PREFIX = process.env.MQTT_TOPIC_PREFIX ?? "statechange";

/** Debounce delay in ms to batch rapid MQTT messages before rendering */
const RENDER_DEBOUNCE_MS = 3000;

/** Every device with its current state; off until a message says otherwise. */
const devices = DEVICES_CONFIG.map((device) => ({ ...device, on: false }));

await using hardware = await initHardware({ mode: "mono" });

let debounceTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Show the current state, batched: each call restarts the timer, so rapid
 * messages (e.g. the retained messages on connect) become one refresh. A
 * change during a render is not lost: the Framework draws the newest frame
 * once the panel is free.
 */
function scheduleUpdate(): void {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(
    () => void hardware.show(<App devices={devices} />),
    RENDER_DEBOUNCE_MS,
  );
}

const url = `mqtt://${MQTT_HOST}:${MQTT_PORT}`;
console.log(`Connecting to MQTT broker at ${url}...`);
const client = mqtt.connect(url, { username: MQTT_USER, password: MQTT_PASS });

client.on("connect", () => {
  const topic = `${MQTT_TOPIC_PREFIX}/#`;
  console.log(`Connected to MQTT broker. Subscribing to ${topic}`);
  // The broker sends the retained messages (the current states) right after
  // the subscribe. Scheduling a render now draws them all in one refresh,
  // and still draws the display if no device has a retained message. So the
  // display never shows a made-up "all off" state.
  client.subscribe(topic, () => scheduleUpdate());
});

client.on("message", (topic: string, payload: Buffer) => {
  const value = payload.toString().toLowerCase();
  if (value !== "on" && value !== "off") return;

  // Find matching device by topic (MQTT delivers full topic including prefix)
  const device = devices.find((d) => topic === `${MQTT_TOPIC_PREFIX}/${d.topic}`);
  const on = value === "on";
  if (!device || device.on === on) return; // unknown device, or no change

  device.on = on;
  console.log(`${device.label}: ${on ? "ON" : "OFF"}`);
  scheduleUpdate();
});

client.on("error", (err) => console.error("MQTT error", err));
client.on("offline", () => console.log("MQTT client offline"));
client.on("reconnect", () => console.log("MQTT reconnecting..."));

await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);

// Stop what keeps the process alive, so it exits once the hardware is released
clearTimeout(debounceTimer);
await client.endAsync();
