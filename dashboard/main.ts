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
import { parseMessage } from "./messages.ts";
import { createRenderScheduler } from "./render-scheduler.ts";
import {
  clearDisplay,
  registerFont,
  registerIconFont,
  renderToDisplay,
  initHardware,
  onButtonPress,
  setLed,
  fontPath,
} from "@tjoskar/eink";
import { once } from "node:events";

registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
registerIconFont();

const ENGINE_HEATER_BUTTON_PIN = 21;
const ENGINE_HEATER_LED_PIN = 13;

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

  // Every frame is a 4-gray full refresh. Declared before `heater` and `mqtt`,
  // which want renders; stopped explicitly at shutdown, before they go.
  using renders = createRenderScheduler({
    build: renderApp,
    show: renderToDisplay,
    clear: clearDisplay,
  });

  if (config.renderOnce) {
    console.log("Rendering dashboard once...");
    await renders.once();
    console.log("Render-once mode — exiting.");
    return;
  }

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
    render: () => renders.want("engine heater"),
  });

  await using mqtt = connectMqtt({
    topics: [STATECHANGE_TOPICS, END_TIME_TOPICS, READING_TOPICS, HA_STATUS_TOPIC],
    onMessage(topic, payload) {
      if (handleMessage(topic, payload)) renders.want("MQTT");
    },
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

  await renders.start(mqtt.ready);

  await onButtonPress(ENGINE_HEATER_BUTTON_PIN, () => heater.press());

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);

  console.log("Shutting down...");
  renders.stop();
}

main().catch((error) => {
  console.error("Fatal error", error instanceof Error ? error : undefined);
  process.exit(1);
});
