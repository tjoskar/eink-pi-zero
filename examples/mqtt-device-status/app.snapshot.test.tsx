import { test } from "vitest";
import { Canvas, render } from "@tjoskar/eink";
import { assertSnapshot } from "../../test/snapshot-utils.ts";
import { App, type DeviceState } from "./app.tsx";

const DEVICES: DeviceState[] = [
  { label: "Washing Machine", icon: "local_laundry_service", on: true },
  { label: "Dryer", icon: "laundry", on: false },
  { label: "Engine Heater", icon: "directions_car", on: true },
  { label: "Bike Charger", icon: "electric_bike", on: false },
];

/** The app as `hardware.show()` builds it: 800x480 in mono. */
async function renderApp(devices: DeviceState[]): Promise<Canvas> {
  const canvas = new Canvas(800, 480, { mode: "mono" });
  await render(<App devices={devices} />, canvas);
  return canvas;
}

test("device status renders with mixed on/off states", async () => {
  const actualPng = (await renderApp(DEVICES)).toPng();

  assertSnapshot(actualPng, "device-status");
});

test("device status renders all devices off", async () => {
  const allOff = DEVICES.map((d) => ({ ...d, on: false }));
  const actualPng = (await renderApp(allOff)).toPng();

  assertSnapshot(actualPng, "device-status-all-off");
});
