import { expect, test } from "vitest";
import { clearDue, isNight } from "./nightly-clear.ts";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);

test("the first render after start clears, at any hour", () => {
  expect(clearDue(at(29, 2), null)).toBe(true);
  expect(clearDue(at(29, 14), null)).toBe(true);
});

test("then the first render each day from 05:00 clears, and only that one", () => {
  const started = at(29, 14);
  expect(clearDue(at(29, 23, 59), started)).toBe(false);
  expect(clearDue(at(30, 0, 30), started)).toBe(false); // night: no Clear
  expect(clearDue(at(30, 4, 59), started)).toBe(false);
  expect(clearDue(at(30, 5), started)).toBe(true);
  expect(clearDue(at(30, 5, 10), at(30, 5))).toBe(false);
  expect(clearDue(at(31, 9), at(30, 5))).toBe(true);
});

test("started at night, the morning does not clear again the same day", () => {
  expect(clearDue(at(30, 6), at(30, 2))).toBe(false);
  expect(clearDue(at(1, 5), at(30, 2))).toBe(true);
});

test("the night pause runs from midnight until 05:00", () => {
  expect(isNight(at(30, 0))).toBe(true);
  expect(isNight(at(30, 4, 59))).toBe(true);
  expect(isNight(at(30, 5))).toBe(false);
  expect(isNight(at(30, 23, 59))).toBe(false);
});
