/**
 * Home Dashboard — Main entry point.
 *
 * Combines MQTT device status and Readings with periodic data refreshes
 * (weather, electricity prices, garbage schedule) to drive a single e-ink
 * dashboard display.
 */
import { renderApp } from "./app.tsx";
import { connectMqtt } from "./mqtt.ts";
import { config, missingConfig } from "./config.ts";
import {
  deviceCell,
  ENGINE_HEATER_TOPIC,
  STATECHANGE_TOPICS,
  ENGINE_HEATER_REQUEST_TOPIC,
  END_TIME_TOPICS,
  setEndTime,
  setConfirmedState,
} from "./components/devices/devices-data.ts";
import { createEngineHeater } from "./components/devices/engine-heater.ts";
import { READING_TOPICS, setReading } from "./readings.ts";
import { HA_STATUS_TOPIC, brokerConnected, brokerLost, setHaStatus } from "./offline.ts";
import { NIGHT_END_HOUR, clearDue, isNight } from "./nightly-clear.ts";
import { parseMessage } from "./messages.ts";
import { coalesce } from "./coalesce.ts";
import {
  type Canvas,
  clearDisplay,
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

let lastClear: Date | null = null;

/**
 * Start the Clear (a white mono full refresh) if it is due. The Framework
 * draws a waiting Clear before any frame, so the caller need not wait for it.
 * Marked done before it runs, so a failing panel gets at most one try a day,
 * and the frame after it is drawn either way.
 */
function clearIfDue(now = new Date()): void {
  if (!clearDue(now, lastClear)) return;
  lastClear = now;
  clearDisplay().then(
    () => console.log("Panel cleared (mono)"),
    (error) => console.error("Clear failed", error instanceof Error ? error : undefined),
  );
}

/** Build a frame: the Clear if due, then the dashboard, fetching its data. */
async function buildFrame(): Promise<Canvas> {
  clearIfDue();
  return renderApp();
}

/** Hand a frame to the Framework; resolves once drawn. Never rejects. */
function showFrame(canvas: Canvas): Promise<void> {
  return renderToDisplay(canvas).then(
    () => console.log("Display updated"),
    (error) => console.error("Failed to draw frame", error instanceof Error ? error : undefined),
  );
}

/**
 * Builds run one at a time; a request during a build builds once more after
 * it. The Framework already draws only the latest frame handed to it, but a
 * build takes a while (fetching data), and two overlapping builds could finish
 * out of order: a frame built from older state would be handed over last and
 * replace the newer one (say the Pending after a button press). One build at
 * a time, the frame handed over last is always the newest. A build does not
 * wait for the draw, so a request during a draw builds at once and its frame
 * replaces any frame still waiting.
 */
const renderLatest = coalesce(async () => {
  try {
    void showFrame(await buildFrame());
  } catch (error) {
    console.error("Failed to build frame", error instanceof Error ? error : undefined);
  }
});

/** Render the dashboard, every frame a 4-gray full refresh. */
function requestRender(reason: string): void {
  console.log(`Render requested: ${reason}`);
  renderLatest();
}

async function main(): Promise<void> {
  const missing = missingConfig();
  if (missing.length > 0) {
    console.error(
      `Missing settings: ${missing.join(", ")}. Add them to the .env file (see "Settings" in dashboard/README.md).`,
    );
    process.exitCode = 1;
    return;
  }

  await using _hardware = await initHardware();

  if (config.renderOnce) {
    console.log("Rendering dashboard once...");
    try {
      await showFrame(await buildFrame());
    } catch (error) {
      console.error("Failed to build frame", error instanceof Error ? error : undefined);
    }
    console.log("Render-once mode — exiting.");
    return;
  }

  // Set when the first render is requested. Until then, messages only update
  // state (and the engine-heater LED), never request a render: the retained
  // Confirmed states and End times arrive at connect and belong in the first
  // frame, not in a second one right after it.
  let firstRenderRequested = false;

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
    device: deviceCell(ENGINE_HEATER_TOPIC),
    render: () => requestRender("engine heater"),
  });

  await using mqtt = connectMqtt({
    topics: [STATECHANGE_TOPICS, END_TIME_TOPICS, READING_TOPICS, HA_STATUS_TOPIC],
    onMessage(topic, payload) {
      const changed = handleMessage(topic, payload);
      return changed && firstRenderRequested;
    },
    onUpdate: () => requestRender("MQTT"),
    onConnectionChange: (connected) => (connected ? brokerConnected() : brokerLost()),
  });

  /** Store a message; returns true if what it changed should be rendered. */
  function handleMessage(topic: string, payload: string): boolean {
    const message = parseMessage(topic, payload);
    if (!message) return false;
    switch (message.kind) {
      // A Reading and the Offline mark show at the next scheduled render,
      // never trigger one.
      case "reading":
        setReading(message.topic, message.payload);
        return false;
      case "haStatus":
        console.log(`Home Assistant status: ${message.payload}`);
        setHaStatus(message.payload);
        return false;
      case "endTime":
        return setEndTime(message.topic, message.payload);
      case "engineHeaterConfirmed":
        console.log(`Engine Heater Confirmed state: ${message.on ? "ON" : "OFF"}`);
        return heater.confirmed(message.on);
    }
    return setConfirmedState(message.topic, message.on);
  }

  const timedOut = await Promise.race([
    mqtt.ready.then(() => false),
    delay(STARTUP_MQTT_WAIT_MS, true),
  ]);
  if (timedOut) console.log("MQTT not ready — rendering without retained state");

  firstRenderRequested = true;
  requestRender("start");

  await onButtonPress(ENGINE_HEATER_BUTTON_PIN, () => heater.press());

  using _refresh = setInterval(() => {
    if (isNight(new Date())) {
      console.log(`Skipping refresh — night (until ${NIGHT_END_HOUR}:00)`);
      return;
    }
    requestRender("hourly refresh");
  }, REFRESH_INTERVAL_MS);

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);

  console.log("Shutting down...");
}

main().catch((error) => {
  console.error("Fatal error", error instanceof Error ? error : undefined);
  process.exit(1);
});
