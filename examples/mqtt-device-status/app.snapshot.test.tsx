import { beforeAll, test } from "vitest";
import { registerFont, registerIconFont, fontPath } from "@tjoskar/eink";
import { assertSnapshot } from "../../test/snapshot-utils.ts";
import { renderApp, type DeviceState } from "./app.tsx";

const DEVICES: DeviceState[] = [
  { label: "Washing Machine", icon: "local_laundry_service", on: true },
  { label: "Dryer", icon: "laundry", on: false },
  { label: "Engine Heater", icon: "directions_car", on: true },
  { label: "Bike Charger", icon: "electric_bike", on: false },
];

beforeAll(() => {
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();
});

test("device status renders with mixed on/off states", async () => {
  const actualPng = (await renderApp(DEVICES)).toPng();

  assertSnapshot(actualPng, "device-status");
});

test("device status renders all devices off", async () => {
  const allOff = DEVICES.map((d) => ({ ...d, on: false }));
  const actualPng = (await renderApp(allOff)).toPng();

  assertSnapshot(actualPng, "device-status-all-off");
});
