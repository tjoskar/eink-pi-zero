/**
 * The rooms of the climate block, from Readings. Every value is read from
 * `readingsState` at render time, so a Reading shows at the next scheduled
 * render.
 */
import {
  ATTIC_TOPICS,
  FOOD_CELLAR_TOPICS,
  LAUNDRY_ROOM_TOPICS,
  LIVING_ROOM_TOPICS,
  getReading,
} from "../../readings.ts";

/** The rooms in the 2×2 grid, row by row. */
const ROOMS = [
  { name: "Vardagsrum", topics: LIVING_ROOM_TOPICS },
  { name: "Tvättstuga", topics: LAUNDRY_ROOM_TOPICS },
  { name: "Kattvind", topics: ATTIC_TOPICS },
  { name: "Matkällare", topics: FOOD_CELLAR_TOPICS },
];

/** Shown in place of a Reading that has not arrived yet. */
const MISSING = "–";

export interface RoomClimate {
  name: string;
  /** e.g. `21,4°` */
  temperature: string;
  /** e.g. `38 %` */
  humidity: string;
}

function formatReading(value: number | undefined, digits: number, unit: string): string {
  return value === undefined ? MISSING : `${value.toFixed(digits).replace(".", ",")}${unit}`;
}

export function getRoomClimates(): RoomClimate[] {
  return ROOMS.map(({ name, topics }) => ({
    name,
    temperature: formatReading(getReading(topics.temperature), 1, "°"),
    humidity: formatReading(getReading(topics.humidity), 0, " %"),
  }));
}
