import { afterAll, beforeAll, beforeEach, test, vi } from "vitest";
import {
  registerFont,
  registerIconFont,
  setTheme,
  EINK_BW_THEME,
  setRequest,
  fontPath,
} from "@tjoskar/eink";
import type { RequestFn } from "@tjoskar/eink";
import {
  MOCK_SMHI_RESPONSE,
  MOCK_OPEN_METEO_UV_RESPONSE,
  MOCK_TIBBER_RESPONSE,
} from "./__fixtures__/mock-api-responses.ts";
import { MOCK_SMHI_WARNINGS, warningsOverTheHouse } from "./__fixtures__/smhi-warnings.ts";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSnapshot } from "../test/snapshot-utils.ts";
import { overrideConfig } from "./config.ts";
import { renderApp } from "./app.tsx";
import { setConfirmedState, setEndTime } from "./components/devices/devices-data.ts";
import {
  ATTIC_TOPICS,
  FOOD_CELLAR_TOPICS,
  LAUNDRY_ROOM_TOPICS,
  LIVING_ROOM_TOPICS,
  OUTDOOR_TEMPERATURE_TOPIC,
  readingsState,
  setReading,
} from "./readings.ts";
import { setHaStatus } from "./offline.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SNAPSHOTS_DIR = join(__dirname, "__snapshots__");

vi.useFakeTimers();
vi.spyOn(console, "log").mockImplementation(() => {});
vi.setSystemTime(new Date(2026, 2, 7, 14, 30, 0));

// Mock node:fs selectively — block cache files but allow font loading
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    existsSync: (path: string) => {
      if (typeof path === "string" && path.includes(".cache/")) return false;
      return actual.existsSync(path);
    },
    writeFileSync: (path: string, ...args: any[]) => {
      if (typeof path === "string" && path.includes(".cache/")) return;
      (actual.writeFileSync as any)(path, ...args);
    },
    mkdirSync: (path: string, ...args: any[]) => {
      if (typeof path === "string" && path.includes(".cache")) return;
      (actual.mkdirSync as any)(path, ...args);
    },
  };
});

let restoreRequest: () => void;
/** The SMHI warnings response (undefined: 503); the real one covers nothing near the house. */
let smhiWarnings: unknown = MOCK_SMHI_WARNINGS;

const mockFetch: RequestFn = async (input, _init) => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

  if (url.includes("opendata-download-warnings.smhi.se")) {
    if (smhiWarnings === undefined) return new Response("down", { status: 503 });
    return Response.json(smhiWarnings);
  }
  if (url.includes("smhi.se")) {
    return Response.json(MOCK_SMHI_RESPONSE);
  }
  if (url.includes("open-meteo.com")) {
    return Response.json(MOCK_OPEN_METEO_UV_RESPONSE);
  }
  if (url.includes("tibber.com")) {
    return Response.json(MOCK_TIBBER_RESPONSE);
  }

  throw new Error(`Unexpected network request: ${url}`);
};

beforeAll(() => {
  overrideConfig({
    tibberToken: "test-token",
    weatherLat: "59.3293",
    weatherLon: "18.0686",
  });
  setTheme({ ...EINK_BW_THEME, defaultFont: "Noto Sans" });
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();

  restoreRequest = setRequest(mockFetch);
});

afterAll(() => {
  restoreRequest();
  vi.useRealTimers();
});

/** Every Device on, every End time slot in use and every Reading set: the fullest layout. */
function setFullState(): void {
  readingsState.set(new Map());
  // Every End time slot in use: the column at its tallest.
  for (const device of ["washing_machine", "dryer", "dishwasher", "printer", "engine_heater"]) {
    setConfirmedState(`controlpanel/statechange/${device}`, true);
  }
  setEndTime("controlpanel/end_time/dryer", "2026-03-07T14:50:00Z");
  setEndTime("controlpanel/end_time/dishwasher", "2026-03-07T15:05:00Z");
  setEndTime("controlpanel/end_time/printer", "2026-03-07T17:20:00Z");

  setReading(OUTDOOR_TEMPERATURE_TOPIC, "4.2");
  const readings: [string, string][] = [
    [LIVING_ROOM_TOPICS.temperature, "21.4"],
    [LIVING_ROOM_TOPICS.humidity, "38"],
    [LAUNDRY_ROOM_TOPICS.temperature, "22.0"],
    [LAUNDRY_ROOM_TOPICS.humidity, "41"],
    [ATTIC_TOPICS.temperature, "10.3"],
    [ATTIC_TOPICS.humidity, "62"],
    [FOOD_CELLAR_TOPICS.temperature, "6.3"],
    [FOOD_CELLAR_TOPICS.humidity, "78"],
  ];
  for (const [topic, value] of readings) setReading(topic, value);
}

beforeEach(setFullState);

test("home dashboard renders consistently", async () => {
  const actualPng = (await renderApp()).toPng();

  assertSnapshot(actualPng, {
    snapshotsDir: SNAPSHOTS_DIR,
    name: "home-dashboard",
  });
});

test("home dashboard with the Offline mark", async () => {
  setHaStatus("offline");
  try {
    assertSnapshot((await renderApp()).toPng(), {
      snapshotsDir: SNAPSHOTS_DIR,
      name: "home-dashboard-offline",
    });
  } finally {
    setHaStatus("online");
  }
});

test("home dashboard with no Readings received yet", async () => {
  readingsState.set(new Map());
  assertSnapshot((await renderApp()).toPng(), {
    snapshotsDir: SNAPSHOTS_DIR,
    name: "home-dashboard-no-readings",
  });
});

test("home dashboard with a Weather warning", async () => {
  smhiWarnings = warningsOverTheHouse(
    {
      level: "ORANGE",
      start: new Date(2026, 2, 7, 13),
      end: new Date(2026, 2, 8, 6),
      description: "Mycket kraftiga vindbyar",
    },
    { level: "YELLOW", start: new Date(2026, 2, 7, 18), description: "Snöfall" },
  );
  try {
    assertSnapshot((await renderApp()).toPng(), {
      snapshotsDir: SNAPSHOTS_DIR,
      name: "home-dashboard-weather-warning",
    });
  } finally {
    smhiWarnings = MOCK_SMHI_WARNINGS;
  }
});

test("a failing warnings endpoint leaves the layout unchanged", async () => {
  smhiWarnings = undefined;
  try {
    assertSnapshot((await renderApp()).toPng(), {
      snapshotsDir: SNAPSHOTS_DIR,
      name: "home-dashboard",
    });
  } finally {
    smhiWarnings = MOCK_SMHI_WARNINGS;
  }
});
