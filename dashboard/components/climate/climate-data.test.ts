import { beforeEach, expect, test } from "vitest";
import { ATTIC_TOPICS, LIVING_ROOM_TOPICS, readingsState, setReading } from "../../readings.ts";
import { getRoomClimates } from "./climate-data.ts";

beforeEach(() => readingsState.set(new Map()));

test("the rooms come in grid order: Vardagsrum, Tvättstuga / Kattvind, Matkällare", () => {
  expect(getRoomClimates().map((room) => room.name)).toEqual([
    "Vardagsrum",
    "Tvättstuga",
    "Kattvind",
    "Matkällare",
  ]);
});

test("a room shows its temperature with one decimal and a comma, and its humidity", () => {
  setReading(LIVING_ROOM_TOPICS.temperature, "21.4");
  setReading(LIVING_ROOM_TOPICS.humidity, "38");
  setReading(ATTIC_TOPICS.temperature, "10");

  const [livingRoom, , attic] = getRoomClimates();
  expect(livingRoom).toEqual({ name: "Vardagsrum", temperature: "21,4°", humidity: "38 %" });
  expect(attic).toMatchObject({ name: "Kattvind", temperature: "10,0°" });
});

test("a Reading not received yet shows a dash", () => {
  expect(getRoomClimates()[0]).toEqual({ name: "Vardagsrum", temperature: "–", humidity: "–" });
});
