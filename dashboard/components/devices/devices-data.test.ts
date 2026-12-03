import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Devices, type LedState, createDevices } from "./devices-data.ts";

const DRYER = "controlpanel/statechange/dryer";
const DRYER_END = "controlpanel/end_time/dryer";
const HEATER = "controlpanel/statechange/engine_heater";
const HEATER_END = "controlpanel/end_time/engine_heater";
const REQUEST = "controlpanel/statechange/request/engine_heater";

let published: [string, string][];
let led: LedState[];
let renders: number;
let devices: Devices;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  published = [];
  led = [];
  renders = 0;
  devices = createDevices({
    publish: (topic, payload) => published.push([topic, payload]),
    setLed: (state) => led.push(state),
    render: () => renders++,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What the Device column shows for a Device. */
const shown = (label: string) => devices.items().find((item) => item.label === label)!;
const dryer = () => shown("Dryer");
const heater = () => ({ on: shown("Engine Heater").on, noAnswer: shown("Engine Heater").noAnswer });
const shownEndTimes = () => devices.items().flatMap((item) => item.endTime ?? []);

// Confirmed states

test("six Devices in the order they are shown, all off until Home Assistant reports", () => {
  expect(devices.items().map(({ label, on }) => [label, on])).toEqual([
    ["Washing Machine", false],
    ["Dryer", false],
    ["Dishwasher", false],
    ["3D Printer", false],
    ["Engine Heater", false],
    ["Bike Charger", false],
  ]);
});

test("a changed Confirmed state renders, an unchanged one does not", () => {
  expect(devices.message(DRYER, "on")).toBe(true);
  expect(devices.message(DRYER, "on")).toBe(false);
  expect(dryer().on).toBe(true);
  expect(devices.message(DRYER, "off")).toBe(true);
  expect(dryer().on).toBe(false);
});

test("a Confirmed state is read in any case", () => {
  expect(devices.message(DRYER, "ON")).toBe(true);
  expect(dryer().on).toBe(true);
  expect(devices.message(DRYER, "Off")).toBe(true);
  expect(dryer().on).toBe(false);
});

test("a Confirmed state that is not on/off is ignored", () => {
  devices.message(DRYER, "on");

  expect(devices.message(DRYER, "unavailable")).toBe(false);
  expect(dryer().on).toBe(true);
});

test("each Confirmed state change is logged once", () => {
  devices.message(DRYER, "on");
  devices.message(DRYER, "on");
  devices.message(HEATER, "off");
  devices.message(HEATER, "on");

  expect(vi.mocked(console.log).mock.calls).toEqual([["Dryer: ON"], ["Engine Heater: ON"]]);
});

test("unknown topics, Readings and the Dashboard's own Request are ignored", () => {
  const before = devices.items();

  for (const topic of [
    "controlpanel/statechange/sauna",
    "controlpanel/end_time/sauna",
    "controlpanel/reading/attic_temperature",
    "controlpanel/status",
    "homeassistant/status",
    "something/else",
    REQUEST,
  ]) {
    expect(devices.message(topic, "on")).toBe(false);
  }
  expect(devices.items()).toEqual(before);
  expect(led).toEqual([]);
});

// End times

test("an End time for a running Device with none shown renders, in local time", () => {
  devices.message(DRYER, "on");

  expect(devices.message(DRYER_END, "2026-03-07T14:50:00Z")).toBe(true);
  expect(shownEndTimes()).toEqual(["15:50"]);
});

test("a changed End time waits for the next render", () => {
  devices.message(DRYER, "on");
  devices.message(DRYER_END, "2026-03-07T14:50:00Z");

  expect(devices.message(DRYER_END, "2026-03-07T14:55:00Z")).toBe(false);
  expect(dryer().endTime).toBe("15:55");
});

test("a Device that is off shows no End time and does not render for one", () => {
  expect(devices.message(DRYER_END, "2026-03-07T14:50:00Z")).toBe(false);

  expect(shownEndTimes()).toEqual([]);
});

test("an End time that arrives before the Device turns on is kept and shows with it", () => {
  devices.message(DRYER_END, "2026-03-07T14:50:00Z");

  expect(devices.message(DRYER, "on")).toBe(true);
  expect(dryer().endTime).toBe("15:50");
});

test("an empty or unreadable End time clears it, without a render", () => {
  devices.message(DRYER, "on");
  devices.message(DRYER_END, "2026-03-07T14:50:00Z");
  expect(devices.message(DRYER_END, "")).toBe(false);
  expect(dryer().endTime).toBeUndefined();

  devices.message(DRYER_END, "2026-03-07T14:50:00Z");
  devices.message(DRYER_END, "unknown");
  expect(dryer().endTime).toBeUndefined();
});

test("a Device that turns off drops its End time", () => {
  devices.message(DRYER, "on");
  devices.message(DRYER_END, "2026-03-07T14:50:00Z");

  devices.message(DRYER, "off");
  devices.message(DRYER, "on");

  expect(dryer().endTime).toBeUndefined();
});

test("each Device has its own End time topic", () => {
  devices.message(DRYER, "on");
  devices.message(HEATER, "on");

  expect(devices.message(HEATER_END, "2026-03-07T05:00:00Z")).toBe(true);
  expect(dryer().endTime).toBeUndefined();
  expect(shown("Engine Heater").endTime).toBe("06:00");
});

// Requests and Pending

test("a press with no Confirmed state yet requests on", () => {
  devices.press();

  expect(published).toEqual([[REQUEST, "on"]]);
});

test("a press toggles from the Confirmed state", () => {
  devices.message(HEATER, "on");

  devices.press();

  expect(published).toEqual([[REQUEST, "off"]]);
});

test("a press shows the requested state at once, renders and blinks the LED while Pending", () => {
  devices.press();

  expect(heater()).toEqual({ on: true, noAnswer: false });
  expect(led).toEqual(["blink"]);
  expect(renders).toBe(1);
});

test("a Confirmed state within 15 s ends the Pending: LED steady, no extra render", () => {
  devices.press();
  vi.advanceTimersByTime(14_000);

  expect(devices.message(HEATER, "on")).toBe(false);

  expect(led).toEqual(["blink", true]);
  expect(heater()).toEqual({ on: true, noAnswer: false });
  vi.advanceTimersByTime(60_000);
  expect(renders).toBe(1);
  expect(led).toEqual(["blink", true]);
});

test("no Confirmed state within 15 s reverts to the last Confirmed state with the no-answer mark", () => {
  devices.message(HEATER, "on");
  devices.press();
  vi.advanceTimersByTime(14_999);
  expect(heater()).toEqual({ on: false, noAnswer: false });

  vi.advanceTimersByTime(1);

  expect(heater()).toEqual({ on: true, noAnswer: true });
  expect(led.at(-1)).toBe(true);
  expect(renders).toBe(2);
});

test("the no-answer mark stays until the next Confirmed state, which clears it and renders", () => {
  devices.press();
  vi.advanceTimersByTime(15_000);
  vi.advanceTimersByTime(600_000);
  expect(heater()).toEqual({ on: false, noAnswer: true });

  expect(devices.message(HEATER, "off")).toBe(true);

  expect(heater()).toEqual({ on: false, noAnswer: false });
});

test("a Confirmed state that does not answer the Request leaves the Pending running", () => {
  devices.message(HEATER, "on");
  devices.press();

  expect(devices.message(HEATER, "on")).toBe(false);

  expect(heater()).toEqual({ on: false, noAnswer: false });
  expect(led.at(-1)).toBe("blink");
  vi.advanceTimersByTime(15_000);
  expect(heater()).toEqual({ on: true, noAnswer: true });
});

test("a press during Pending is ignored", () => {
  devices.press();
  vi.advanceTimersByTime(10_000);

  devices.press();

  expect(published).toEqual([[REQUEST, "on"]]);
  expect(renders).toBe(1);
  vi.advanceTimersByTime(5_000);
  expect(heater()).toEqual({ on: false, noAnswer: true });
});

test("a new press hides the no-answer mark while its Request is Pending", () => {
  devices.press();
  vi.advanceTimersByTime(15_000);

  devices.press();

  expect(heater()).toEqual({ on: true, noAnswer: false });
});

test("a press only Pends the engine heater", () => {
  devices.press();

  expect(
    devices
      .items()
      .filter((item) => item.on)
      .map((item) => item.label),
  ).toEqual(["Engine Heater"]);
});

test("a change made in Home Assistant shows up without a press, and sets the LED", () => {
  expect(devices.message(HEATER, "on")).toBe(true);

  expect(heater()).toEqual({ on: true, noAnswer: false });
  expect(led).toEqual([true]);
});

test("the first Confirmed state always sets the LED; a repeat does not resend it", () => {
  devices.message(HEATER, "off");
  devices.message(HEATER, "off");

  expect(led).toEqual([false]);
});

test("other Devices never touch the LED", () => {
  devices.message(DRYER, "on");

  expect(led).toEqual([]);
});

test("an Auto-off renders, turns the LED off and drops the heater's End time", () => {
  devices.message(HEATER, "on");
  devices.message(HEATER_END, "2026-11-28T06:00:00Z");

  expect(devices.message(HEATER, "off")).toBe(true);

  expect(heater()).toEqual({ on: false, noAnswer: false });
  expect(led).toEqual([true, false]);
  devices.message(HEATER, "on");
  expect(shown("Engine Heater").endTime).toBeUndefined();
});

test("turning off while an off Request is Pending drops the End time too", () => {
  devices.message(HEATER, "on");
  devices.message(HEATER_END, "2026-11-28T06:00:00Z");
  devices.press();

  devices.message(HEATER, "off");
  devices.message(HEATER, "on");

  expect(shown("Engine Heater").endTime).toBeUndefined();
});

test("an End time renders when it appears under a heater shown as on while Pending", () => {
  devices.press();

  expect(devices.message(HEATER_END, "2026-03-07T05:00:00Z")).toBe(true);
  expect(shown("Engine Heater").endTime).toBe("06:00");
});

test("an End time does not render under a heater shown as off while Pending", () => {
  devices.message(HEATER, "on");
  devices.press();

  expect(devices.message(HEATER_END, "2026-03-07T05:00:00Z")).toBe(false);
  expect(shown("Engine Heater").endTime).toBeUndefined();
});

// Disposing

test("disposing cancels a Pending revert", () => {
  devices.press();

  devices[Symbol.dispose]();
  vi.advanceTimersByTime(15_000);

  expect(renders).toBe(1);
});

test("a press after disposing is ignored", () => {
  devices[Symbol.dispose]();

  devices.press();

  expect(published).toEqual([]);
  expect(led).toEqual([]);
  expect(renders).toBe(0);
});

test("a Confirmed state after disposing is ignored and leaves the LED alone", () => {
  devices[Symbol.dispose]();

  expect(devices.message(HEATER, "on")).toBe(false);
  expect(led).toEqual([]);
});
