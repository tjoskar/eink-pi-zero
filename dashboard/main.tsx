/**
 * Home Dashboard — Main entry point.
 *
 * Combines MQTT device status and Readings with periodic data refreshes
 * (weather, electricity prices, garbage schedule) to drive a single e-ink
 * dashboard display.
 */
import { App } from "./app.tsx";
import { connectMqtt } from "./mqtt.ts";
import { config, missingConfig } from "./config.ts";
import { DEVICE_TOPICS, createDevices } from "./components/devices/devices-data.ts";
import { READING_TOPICS, isReadingTopic, setReading } from "./readings.ts";
import { HA_STATUS_TOPIC, brokerConnected, brokerLost, setHaStatus } from "./offline.ts";
import { createRenderScheduler } from "./render-scheduler.ts";
import { initHardware } from "@tjoskar/eink";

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

  // Every frame is a 4-gray full refresh.
  await using hardware = await initHardware({ mode: "gray4" });

  // Declared before `renders` (whose frames show it) and `mqtt`, so it is
  // disposed after them: no Confirmed state can reach disposed Devices. It
  // publishes and wants renders only on a button press or its revert, and the
  // button is subscribed after both exist.
  using devices = createDevices({
    publish: (topic, payload) => mqtt.publish(topic, payload),
    setLed(state) {
      try {
        hardware.setLed(ENGINE_HEATER_LED_PIN, state);
      } catch (err) {
        console.error("LED error", err instanceof Error ? err : undefined);
      }
    },
    render: () => renders.want("engine heater"),
  });

  // Declared before `mqtt`, which wants renders; stopped explicitly at
  // shutdown, before it goes.
  using renders = createRenderScheduler({
    show: () => hardware.show(<App devices={devices} />),
    clear: hardware.clear,
  });

  if (config.renderOnce) {
    console.log("Rendering dashboard once...");
    await renders.once();
    console.log("Render-once mode — exiting.");
    return;
  }

  await using mqtt = connectMqtt({
    topics: [...DEVICE_TOPICS, READING_TOPICS, HA_STATUS_TOPIC],
    onMessage(topic, payload) {
      if (handleMessage(topic, payload)) renders.want("MQTT");
    },
    onConnectionChange: (connected) => (connected ? brokerConnected() : brokerLost()),
  });

  /** Store a message; returns true if what it changed should be rendered. */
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
    return devices.message(topic, payload);
  }

  await renders.start(mqtt.ready);

  hardware.onButtonPress(ENGINE_HEATER_BUTTON_PIN, () => devices.press());

  await hardware.stopped;

  console.log("Shutting down...");
  renders.stop();
}

main().catch((error) => {
  console.error("Fatal error", error instanceof Error ? error : undefined);
  process.exit(1);
});
