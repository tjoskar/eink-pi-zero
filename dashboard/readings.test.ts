import { beforeEach, expect, test } from "vitest";
import {
  ATTIC_TOPICS,
  OUTDOOR_TEMPERATURE_TOPIC,
  getReading,
  isReadingTopic,
  readingsState,
  setReading,
} from "./readings.ts";

beforeEach(() => readingsState.set(new Map()));

test("Reading topics are told apart from the rest", () => {
  expect(isReadingTopic("controlpanel/reading/attic_temperature")).toBe(true);
  expect(isReadingTopic("controlpanel/statechange/dryer")).toBe(false);
  expect(isReadingTopic("controlpanel/status")).toBe(false);
  expect(isReadingTopic("homeassistant/status")).toBe(false);
});

test("a Reading is stored as a number", () => {
  setReading(ATTIC_TOPICS.temperature, "3.4");

  expect(getReading(ATTIC_TOPICS.temperature)).toBe(3.4);
});

test("a Reading that is not a number clears it", () => {
  setReading(OUTDOOR_TEMPERATURE_TOPIC, "4.2");
  setReading(OUTDOOR_TEMPERATURE_TOPIC, "unavailable");
  expect(getReading(OUTDOOR_TEMPERATURE_TOPIC)).toBeUndefined();

  setReading(OUTDOOR_TEMPERATURE_TOPIC, "4.2");
  setReading(OUTDOOR_TEMPERATURE_TOPIC, "");
  expect(getReading(OUTDOOR_TEMPERATURE_TOPIC)).toBeUndefined();
});
