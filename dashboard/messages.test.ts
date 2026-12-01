import { expect, test } from "vitest";
import { parseMessage } from "./messages.ts";

test("a Reading", () => {
  expect(parseMessage("controlpanel/reading/attic_temperature", "3.4")).toEqual({
    kind: "reading",
    topic: "controlpanel/reading/attic_temperature",
    payload: "3.4",
  });
});

test("Home Assistant's status", () => {
  expect(parseMessage("homeassistant/status", "offline")).toEqual({
    kind: "haStatus",
    payload: "offline",
  });
});

test("an End time, also an empty one", () => {
  expect(parseMessage("controlpanel/end_time/dryer", "2026-03-07T15:05:00Z")).toEqual({
    kind: "endTime",
    topic: "controlpanel/end_time/dryer",
    payload: "2026-03-07T15:05:00Z",
  });
  expect(parseMessage("controlpanel/end_time/dryer", "")).toEqual({
    kind: "endTime",
    topic: "controlpanel/end_time/dryer",
    payload: "",
  });
});

test("a Device's Confirmed state, in any case", () => {
  expect(parseMessage("controlpanel/statechange/dryer", "ON")).toEqual({
    kind: "confirmed",
    topic: "controlpanel/statechange/dryer",
    on: true,
  });
  expect(parseMessage("controlpanel/statechange/dryer", "off")).toEqual({
    kind: "confirmed",
    topic: "controlpanel/statechange/dryer",
    on: false,
  });
});

test("the engine heater's Confirmed state", () => {
  expect(parseMessage("controlpanel/statechange/engine_heater", "on")).toEqual({
    kind: "engineHeaterConfirmed",
    on: true,
  });
});

test("a Confirmed state that is not on/off is ignored", () => {
  expect(parseMessage("controlpanel/statechange/dryer", "unavailable")).toBeNull();
});

test("the Dashboard's own engine heater Request is ignored", () => {
  expect(parseMessage("controlpanel/statechange/request/engine_heater", "on")).toBeNull();
});

test("unknown topics are ignored", () => {
  expect(parseMessage("controlpanel/status", "online")).toBeNull();
  expect(parseMessage("something/else", "on")).toBeNull();
});
