/**
 * Home Dashboard — Main entry point.
 *
 * Combines MQTT device status and Readings with periodic data refreshes
 * (weather, electricity prices, garbage schedule) to drive a single e-ink
 * dashboard display.
 */
import { renderApp } from "./app.tsx";
import { connectMqtt } from "./mqtt.ts";
import { config } from "./config.ts";
import {
  devicesState,
  ENGINE_HEATER_TOPIC,
  STATECHANGE_TOPICS,
  ENGINE_HEATER_REQUEST_TOPIC,
  END_TIME_TOPICS,
  isEndTimeTopic,
  setEndTime,
  setConfirmedState,
} from "./components/devices/devices.tsx";
import { createEngineHeater } from "./components/devices/engine-heater.ts";
import { READING_TOPICS, isReadingTopic, setReading } from "./readings.ts";
import { HA_STATUS_TOPIC, brokerConnected, brokerLost, setHaStatus } from "./offline.tsx";
import { CLEAR_FROM_HOUR, clearDue } from "./nightly-clear.ts";
import {
  Canvas,
  setTheme,
  EINK_BW_THEME,
  registerFont,
  registerIconFont,
  renderToDisplay,
  initHardware,
  onButtonPress,
  setLed,
  fontPath,
} from "@tjoskar/eink";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

setTheme({ ...EINK_BW_THEME, defaultFont: "Noto Sans" });
registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
registerIconFont();

const ENGINE_HEATER_BUTTON_PIN = 21;
const ENGINE_HEATER_LED_PIN = 13;

/** Periodic refresh interval for weather/electricity data (1 hour) */
const REFRESH_INTERVAL_MS = 3_600_000;

/**
 * The longest the first render waits for the broker and its retained
 * messages, so an unreachable broker never holds up the first frame for long.
 */
const STARTUP_MQTT_WAIT_MS = 5_000;

let isUpdating = false;
let renderQueued = false;
let lastClear: Date | null = null;

/**
 * The Clear: a white mono full refresh, the same bytes as the driver's
 * `Epd.clear()`. Marked done before it runs, so a failing panel gets at most
 * one try a day, and the frame after it is drawn either way.
 */
async function clearPanel(): Promise<void> {
  lastClear = new Date();
  try {
    await renderToDisplay(Canvas.create(800, 480, { mode: "mono" }), { fast: false, clear: false });
    console.log("Panel cleared (mono)");
  } catch (error) {
    console.error("Clear failed", error instanceof Error ? error : undefined);
  }
}

/**
 * Render the dashboard to the panel, every frame a 4-gray full refresh. A
 * call during a render queues one more render afterwards (calls coalesce), so
 * state changed mid-render still shows. Renders run one at a time from here,
 * so a frame never replaces a Clear waiting for the refresh guard.
 */
async function updateDisplay(): Promise<void> {
  if (isUpdating) {
    console.log("Render in progress — queueing another");
    renderQueued = true;
    return;
  }

  isUpdating = true;
  try {
    do {
      renderQueued = false;
      try {
        if (clearDue(new Date(), lastClear)) await clearPanel();
        const canvas = await renderApp();
        await renderToDisplay(canvas);
        console.log("Display updated");
      } catch (error) {
        console.error("Failed to update display", error instanceof Error ? error : undefined);
      }
    } while (renderQueued);
  } finally {
    isUpdating = false;
  }
}

async function main(): Promise<void> {
  await using _hardware = await initHardware();

  if (config.renderOnce) {
    console.log("Rendering dashboard once...");
    await updateDisplay();
    console.log("Render-once mode — exiting.");
    return;
  }

  // Until the first render starts, messages only update state (and the
  // engine-heater LED), never trigger a render: the retained Confirmed states
  // and End times arrive at connect and belong in the first frame, not in a
  // second one right after it.
  let started = false;

  // Declared before `mqtt` so it is disposed after it: no Confirmed state can
  // reach a disposed heater. It only publishes on a button press, and the
  // button is subscribed after `mqtt` exists.
  using heater = createEngineHeater({
    publish(payload) {
      console.log(`Button: Engine Heater Request → ${payload.toUpperCase()}`);
      mqtt.publish(ENGINE_HEATER_REQUEST_TOPIC, payload);
    },
    setLed: (state) =>
      setLed(ENGINE_HEATER_LED_PIN, state).catch((err) =>
        console.error("LED error", err instanceof Error ? err : undefined),
      ),
    show(shown) {
      const devices = devicesState.get();
      const device = devices.get(ENGINE_HEATER_TOPIC);
      if (device)
        devicesState.set(new Map(devices).set(ENGINE_HEATER_TOPIC, { ...device, ...shown }));
    },
    render: () =>
      updateDisplay().catch((err) =>
        console.error("Render error", err instanceof Error ? err : undefined),
      ),
  });

  await using mqtt = connectMqtt({
    topics: [STATECHANGE_TOPICS, END_TIME_TOPICS, READING_TOPICS, HA_STATUS_TOPIC],
    onMessage: (topic, payload) => handleMessage(topic, payload) && started,
    onUpdate: () =>
      updateDisplay().catch((err) =>
        console.error("Render error", err instanceof Error ? err : undefined),
      ),
    onConnectionChange: (connected) => (connected ? brokerConnected() : brokerLost()),
  });

  /** Store a message; returns true if it should trigger a render. */
  function handleMessage(topic: string, payload: string): boolean {
    // A Reading and the Offline mark show at the next scheduled render,
    // never trigger one.
    if (isReadingTopic(topic)) {
      setReading(topic, payload);
      return false;
    }
    if (topic === HA_STATUS_TOPIC) {
      console.log(`Home Assistant status: ${payload}`);
      setHaStatus(payload);
      return false;
    }
    if (isEndTimeTopic(topic)) return setEndTime(topic, payload);

    const value = payload.toLowerCase();
    if (value !== "on" && value !== "off") return false;
    const on = value === "on";

    if (topic === ENGINE_HEATER_TOPIC) {
      console.log(`Engine Heater Confirmed state: ${on ? "ON" : "OFF"}`);
      return heater.confirmed(on);
    }

    return setConfirmedState(topic, on);
  }

  const timedOut = await Promise.race([
    mqtt.ready.then(() => false),
    delay(STARTUP_MQTT_WAIT_MS, true),
  ]);
  if (timedOut) console.log("MQTT not ready — rendering without retained state");

  console.log("Rendering initial dashboard...");
  started = true;
  await updateDisplay();

  await onButtonPress(ENGINE_HEATER_BUTTON_PIN, () => heater.press());

  using _refresh = setInterval(() => {
    const hour = new Date().getHours();
    if (hour < CLEAR_FROM_HOUR) {
      console.log("Skipping refresh — nighttime (00:00-05:00)");
      return;
    }
    console.log("Periodic refresh triggered");
    updateDisplay().catch((err) =>
      console.error("Periodic refresh error", err instanceof Error ? err : undefined),
    );
  }, REFRESH_INTERVAL_MS);

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);

  console.log("Shutting down...");
}

main().catch((error) => {
  console.error("Fatal error", error instanceof Error ? error : undefined);
  process.exit(1);
});
