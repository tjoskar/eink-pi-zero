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
import { renderApp } from "./app.tsx";
import { DEVICES_CONFIG } from "./devices.ts";
import {
  renderToDisplay,
  initHardware,
  registerFont,
  registerIconFont,
  setTheme,
  EINK_BW_THEME,
  fontPath,
} from "@tjoskar/eink";
import { once } from "node:events";

const MQTT_HOST = process.env.MQTT_HOST ?? "localhost";
const MQTT_PORT = parseInt(process.env.MQTT_PORT ?? "1883", 10);
const MQTT_USER = process.env.MQTT_USERNAME;
const MQTT_PASS = process.env.MQTT_PASSWORD;
const MQTT_TOPIC_PREFIX = process.env.MQTT_TOPIC_PREFIX ?? "statechange";

/** Debounce delay in ms to batch rapid MQTT messages before rendering */
const RENDER_DEBOUNCE_MS = 3000;

/** Every device with its current state; off until a message says otherwise. */
const devices = DEVICES_CONFIG.map((device) => ({ ...device, on: false }));

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Render the current state. A state change during a render is not lost: the
 * Framework draws the latest canvas once the panel is free.
 */
async function updateDisplay(): Promise<void> {
  try {
    const canvas = await renderApp(devices);
    await renderToDisplay(canvas);
    console.log("Display updated");
  } catch (error) {
    console.error("Failed to update display", error);
  }
}

/**
 * Schedule a debounced display update. Resets the timer on each call
 * so rapid messages (e.g. retained messages on connect) are batched.
 */
function scheduleUpdate(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void updateDisplay();
  }, RENDER_DEBOUNCE_MS);
}

function connectMqtt(): mqtt.MqttClient {
  const url = `mqtt://${MQTT_HOST}:${MQTT_PORT}`;
  console.log(`Connecting to MQTT broker at ${url}...`);

  const client = mqtt.connect(url, {
    username: MQTT_USER,
    password: MQTT_PASS,
  });

  client.on("connect", () => {
    const topic = `${MQTT_TOPIC_PREFIX}/#`;
    console.log(`Connected to MQTT broker. Subscribing to ${topic}`);
    // The broker sends the retained messages (the current states) right after
    // the subscribe. Scheduling a render now draws them all in one refresh,
    // and still draws the display if no device has a retained message.
    client.subscribe(topic, () => scheduleUpdate());
  });

  client.on("message", (topic: string, payload: Buffer) => {
    const value = payload.toString().toLowerCase();
    const isOn = value === "on";
    const isOff = value === "off";

    if (!isOn && !isOff) return;

    // Find matching device by topic (MQTT delivers full topic including prefix)
    const device = devices.find((d) => topic === `${MQTT_TOPIC_PREFIX}/${d.topic}`);
    if (!device) return;

    if (device.on === isOn) return; // no change

    device.on = isOn;
    console.log(`${device.label}: ${isOn ? "ON" : "OFF"}`);
    scheduleUpdate();
  });

  client.on("error", (err) => {
    console.error("MQTT error", err);
  });

  client.on("offline", () => {
    console.log("MQTT client offline");
  });

  client.on("reconnect", () => {
    console.log("MQTT reconnecting...");
  });

  return client;
}

async function main(): Promise<void> {
  // Configure theme and fonts before any rendering
  setTheme({ ...EINK_BW_THEME, defaultFont: "Noto Sans" });
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();

  await using _hardware = await initHardware();

  // The first render happens once subscribed (see connectMqtt), so the
  // display never shows a made-up "all off" state.
  const client = connectMqtt();

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);

  // Stop what keeps the process alive, so it exits once the hardware is released
  if (debounceTimer) clearTimeout(debounceTimer);
  await client.endAsync();
}

await main();
