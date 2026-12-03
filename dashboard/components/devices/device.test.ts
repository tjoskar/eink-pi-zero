import { expect, test } from "vitest";
import {
  type Device,
  confirm,
  deviceItems,
  endTimeAppeared,
  request,
  revert,
  shownChanged,
  shownOn,
  withEndTime,
} from "./device.ts";

const off: Device = { label: "Engine Heater", icon: "directions_car", confirmed: false };
const on = confirm(off, true);
const END = new Date("2026-03-07T14:50:00Z");

test("the shown state is the requested one while Pending, else the Confirmed state", () => {
  expect(shownOn(off)).toBe(false);
  expect(shownOn(request(off, true))).toBe(true);
  expect(shownOn(request(on, false))).toBe(false);
});

test("a Confirmed state that answers the Request ends the Pending without a visible change", () => {
  const pending = request(off, true);

  const answered = confirm(pending, true);

  expect(answered.pending).toBeUndefined();
  expect(shownChanged(pending, answered)).toBe(false);
});

test("a Confirmed state that does not answer the Request leaves the Pending running", () => {
  const pending = request(on, false);

  const next = confirm(pending, true);

  expect(next.pending).toBe(false);
  expect(shownChanged(pending, next)).toBe(false);
});

test("a revert shows the Confirmed state with the no-answer mark", () => {
  const reverted = revert(request(on, false));

  expect(shownOn(reverted)).toBe(true);
  expect(reverted.noAnswer).toBe(true);
  expect(shownChanged(request(on, false), reverted)).toBe(true);
});

test("the next Confirmed state or Request clears the no-answer mark", () => {
  const reverted = revert(request(off, true));

  expect(confirm(reverted, false).noAnswer).toBe(false);
  expect(shownChanged(reverted, confirm(reverted, false))).toBe(true);
  expect(request(reverted, true).noAnswer).toBe(false);
});

test("turning off drops the End time, also while a Request is Pending", () => {
  expect(confirm(withEndTime(on, END), false).endTime).toBeUndefined();
  expect(confirm(request(withEndTime(on, END), false), false).endTime).toBeUndefined();
  expect(confirm(withEndTime(on, END), true).endTime).toEqual(END);
});

test("an End time renders when it appears under a Device shown as on", () => {
  expect(endTimeAppeared(on, withEndTime(on, END))).toBe(true);
  // Pending on: the icon already shows as on, so its End time shows too.
  expect(endTimeAppeared(request(off, true), withEndTime(request(off, true), END))).toBe(true);
});

test("an End time does not render under a Device shown as off, nor when one already shows", () => {
  expect(endTimeAppeared(off, withEndTime(off, END))).toBe(false);
  // Pending off: the icon shows as off, so its End time would not show.
  expect(endTimeAppeared(request(on, false), withEndTime(request(on, false), END))).toBe(false);
  const shown = withEndTime(on, END);
  expect(endTimeAppeared(shown, withEndTime(shown, new Date("2026-03-07T15:00:00Z")))).toBe(false);
});

test("a Device item shows the shown state, the no-answer mark and the End time in local time", () => {
  expect(deviceItems([withEndTime(on, END), revert(request(off, true))])).toEqual([
    { label: "Engine Heater", icon: "directions_car", on: true, noAnswer: false, endTime: "15:50" },
    {
      label: "Engine Heater",
      icon: "directions_car",
      on: false,
      noAnswer: true,
      endTime: undefined,
    },
  ]);
});
